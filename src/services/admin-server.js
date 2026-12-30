import {readOnboardingStatus} from './onboarding-status.js';
import { salonSnapshot, topServices } from './analytics.js';
import { getSalonSettings, setSalonSetting } from './salon-settings.js';
import { salonProfile } from './salon-profile.js';
import { addToWaitlist, withdrawFromWaitlist, listWaitlist, listWaitlistOptions } from './waitlist/waitlist.js';
import { getMetrics } from '../observability/metrics.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {assertChatId, isChatPaused, setChatPaused, listChats, listMessages, listIncidents, countHumanRequests, deleteChatData, readHoursPlan, replaceHoursPlan, readClientDetails, writeClientNote, readAbsences, saveAbsence, deleteAbsence, listProfessionals, searchClients, updatePrivacyRequest} from './salon-operations.js';
import {resolveOllamaBase,isAIEnabled} from '../ai/ollama-client.js';
import express from 'express';
import {buildNotice,needsApproval} from './appointment-notices.js';
import {readLiveFeed} from './live-feed.js';
import {checkCalendarSlot} from './calendar-guard.js';
import {getCalendarClient,getCalendarServiceEmail} from './gcal.js';
import {checkCalendarAccess} from './calendar-access.js';
import {sendTeamCode,confirmTeamCode} from './team-notices.js';
import QRCode from 'qrcode';
import {isCalendarPaused} from './calendar-maintenance.js';

function tokenMatches(actual, expected) {
  const a = crypto.createHash('sha256').update(actual).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

export function createAdminApp(state, actions, { token = process.env.ADMIN_TOKEN, origins = process.env.ADMIN_ALLOWED_ORIGINS || '' } = {}) {
  if (typeof token !== 'string' || token.trim().length < 32) {
    throw new Error('ADMIN_TOKEN deve contenere almeno 32 caratteri');
  }
  const allowedOrigins = new Set(origins.split(',').map(s => s.trim()).filter(Boolean));
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    const origin = req.headers.origin;
    if (origin) {
      if (!allowedOrigins.has(origin)) return res.status(403).json({ ok: false, error: 'origin_not_allowed' });
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Admin-Token');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
  // /health verifica solo il processo; /ready segnala se WhatsApp e' davvero operativo.
  app.get('/health', (_req, res) => res.type('text').send('OK'));
  app.get('/ready', (_req, res) => {
    const ready = Boolean(state.online) && state.dbOnline !== false;
    res.status(ready ? 200 : 503).json({ ready });
  });

  // Il limite vale per chi sbaglia il token. La dashboard passa tutta dallo stesso indirizzo interno:
  // contarne le richieste valide bloccherebbe il salone con due schede aperte.
  const failures = new Map();
  app.use((req, res, next) => {
    const now = Date.now();
    for (const [key, value] of failures) if (now - value.since >= 60_000) failures.delete(key);
    // The socket address cannot be spoofed with X-Forwarded-For.
    const ip = req.socket.remoteAddress || 'unknown';
    const entry = failures.get(ip);
    if (entry?.count >= 60 || (!entry && failures.size >= 10_000)) return res.sendStatus(429);
    if (!tokenMatches(String(req.headers['x-admin-token'] || ''), token)) {
      failures.set(ip, { since: entry?.since ?? now, count: (entry?.count ?? 0) + 1 });
      return res.status(401).json({ ok: false, error: 'unauthorized' });
    }
    next();
  });
  app.use(express.json({ limit: '50kb' }));
  app.get('/status', (_req, res) => res.json({ online: Boolean(state.online), hasError: Boolean(state.lastError) }));
  app.get('/api/onboarding', async (_req, res) => {
    try { res.json(await readOnboardingStatus({state,calendarPaused:isCalendarPaused()})); }
    catch { res.status(503).json({error:'onboarding_unavailable'}); }
  });
  app.get('/metrics', (_req, res) => res.json({ counters: getMetrics(), online: Boolean(state.online) }));
  app.get('/api/session/qr', (_req, res) => {
    const age = Date.now() - Number(state.qrUpdatedAt || 0);
    const fresh = Number.isFinite(age) && age >= 0 && age < 20_000;
    res.json({ connected: Boolean(state.online), qr: !state.online && fresh ? state.qrDataUrl : null });
  });
  app.get('/diagnostics', (_req, res) => res.json({
    whatsappReady: Boolean(state.online),
    databaseReady: state.dbOnline !== false,
    licenseStatus: state.licenseStatus || 'unknown',
    lastCalendarRecoveryAt: state.lastCalendarRecoveryAt || null,
    lastInboundSyncAt: state.lastInboundSyncAt || null,
    lastInboundSyncStatus: isCalendarPaused()?'suspended_for_reconciliation':(state.lastInboundSyncStatus || 'disabled'),
    calendarMaintenance: isCalendarPaused(),
    messages: typeof state.queueSnapshot === 'function' ? state.queueSnapshot() : null,
    metrics: getMetrics(),
    aiConfigured: isAIEnabled(),
    aiIntentConfigured: process.env.AI_INTENT_ENABLED === '1',
  }));

  // Internal authenticated gate for dashboard booking writes: never confirm if
  // Calendar is unreachable, misconfigured or contains external busy events.
  app.post('/api/calendar/check-slot', async(req,res)=>{
    if(!state.dbPool)return res.status(503).json({error:'database_unavailable'});
    if(isCalendarPaused())return res.status(503).json({error:'calendar_reconciliation_required'});
    try{
      const calendar=await getCalendarClient();
      const result=await checkCalendarSlot({db:state.dbPool,calendar,request:req.body,
        defaultCalendarId:process.env.CALENDAR_ID});
      res.status(result.available?200:409).json(result);
    }catch(error){
      const code=error instanceof TypeError?400:(error.status===404||error.status===422?error.status:503);
      res.status(code).json({error:code===503?'calendar_unavailable':error.message});
    }
  });

  app.get('/api/calendar/access', async(_req,res)=>{
    if(!state.dbPool)return res.status(503).json({error:'database_unavailable'});
    try{res.json(await checkCalendarAccess({db:state.dbPool,calendar:await getCalendarClient(),shareWith:await getCalendarServiceEmail()}));}
    catch{res.status(503).json({error:'calendar_unavailable'});}
  });
  // Il QR nasce qui dentro: l'invito di una persona non passa da siti che fanno QR.
  app.post('/api/qr', async(req,res)=>{
    const text=req.body?.text;
    if(typeof text!=='string'||!text||text.length>300)return res.status(400).json({error:'invalid_qr_text'});
    try{res.json({qr:await QRCode.toDataURL(text,{type:'image/png',errorCorrectionLevel:'M',margin:2,width:440})});}
    catch{res.status(503).json({error:'qr_unavailable'});}
  });
  app.post('/api/team/code', async(req,res)=>{
    if(!state.dbPool)return res.status(503).json({error:'database_unavailable'});
    if(!state.online||typeof actions?.sendText!=='function')return res.status(503).json({error:'client_not_ready'});
    try{res.json(await sendTeamCode(state.dbPool,{memberId:req.body?.memberId,phone:req.body?.phone,ownNumber:state.whatsappNumber},actions.sendText));}
    catch(error){if(error?.status)return res.status(error.status).json({error:error.code});return undelivered(res,error);}
  });
  app.post('/api/team/code/confirm', async(req,res)=>{
    if(!state.dbPool)return res.status(503).json({error:'database_unavailable'});
    try{res.json(await confirmTeamCode(state.dbPool,{memberId:req.body?.memberId,code:req.body?.code}));}
    catch(error){res.status(error?.status||503).json({error:error?.status?error.code:'team_code_unavailable'});}
  });

  // Authenticated operational API; never exposes clients or conversation contents.
  app.get('/api/analytics', async (req, res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try { const [months,services] = await Promise.all([salonSnapshot(state.dbPool,{months:req.query.months}),topServices(state.dbPool,{months:req.query.months})]); res.json({months,services}); }
    catch { res.status(503).json({error:'analytics_unavailable'}); }
  });
  app.get('/api/settings', async (_req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try {
      // Finche' non si salva dalla dashboard valgono i dati scritti dall'installazione
      const {name,phone,address,notice,reviewUrl} = salonProfile(), booking_approval = needsApproval()?'1':'0';
      res.json({settings: {salon_name:name,salon_phone:phone,salon_address:address,appointment_notice:notice,review_url:reviewUrl,booking_approval,...await getSalonSettings(state.dbPool)}});
    }
    catch { res.status(503).json({error:'settings_unavailable'}); }
  });
  app.put('/api/settings', async (req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try { await setSalonSetting(state.dbPool,req.body?.key,req.body?.value);res.json({ok:true}); }
    catch (error) { res.status(error.message==='Invalid salon setting'?400:503).json({error:'settings_update_failed'}); }
  });
  app.get('/api/waitlist/options', async(_req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try {res.json(await listWaitlistOptions(state.dbPool));}
    catch {res.status(503).json({error:'waitlist_options_unavailable'});}
  });
  app.get('/api/waitlist', async(_req,res) => {
    try {res.json({requests:await listWaitlist(state.dbPool)});}
    catch {res.status(503).json({error:'waitlist_unavailable'});}
  });
  app.post('/api/waitlist/opt-in', async(req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try {
      const requestId = await addToWaitlist(state.dbPool,{chatId:req.body?.chatId,
        earliestAt:req.body?.earliestAt,latestAt:req.body?.latestAt,
        serviceId:req.body?.serviceId,professionalId:req.body?.professionalId,
        consent:req.body?.consent});
      res.status(201).json({requestId});
    } catch { res.status(400).json({error:'waitlist_request_invalid'}); }
  });
  app.post('/api/waitlist/withdraw', async(req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try { const count = await withdrawFromWaitlist(state.dbPool,req.body?.chatId);res.json({withdrawn:count}); }
    catch {res.status(503).json({error:'waitlist_unavailable'});}
  });

  app.get('/api/schedule',async(_req,res)=>{
    try{res.json(await readHoursPlan(state.dbPool));}catch{res.status(503).json({error:'schedule_unavailable'});}
  });
  app.put('/api/schedule',async(req,res)=>{
    try{res.json(await replaceHoursPlan(state.dbPool,req.body));}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'schedule_update_failed'});}
  });
  app.get('/api/absences', async (_req,res)=>{
    try{const [absences,professionals]=await Promise.all([readAbsences(state.dbPool),listProfessionals(state.dbPool)]);
      res.json({absences,professionals});}
    catch {res.status(503).json({error:'absences_unavailable'});}
  });
  app.post('/api/absences', async (req,res)=>{
    try{res.status(201).json(await saveAbsence(state.dbPool,{professionalId:Number(req.body?.professionalId),
      startDay:req.body?.startDay,endDay:req.body?.endDay}));}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'absence_invalid'});}
  });
  app.post('/api/absences/delete', async (req,res)=>{
    try{res.json(await deleteAbsence(state.dbPool,Number(req.body?.id)));}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'absence_delete_failed'});}
  });
  app.get('/api/clients/search',async(req,res)=>{
    try{res.json({clients:await searchClients(state.dbPool,String(req.query.q||''))});}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'clients_search_unavailable'});}
  });
  app.get('/api/client',async(req,res)=>{
    try{const client=await readClientDetails(state.dbPool,Number(req.query.id));
      if(!client)return res.status(404).json({error:'not_found'});res.json({client});}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'client_unavailable'});}
  });
  app.put('/api/client/note',async(req,res)=>{
    try{res.json(await writeClientNote(state.dbPool,Number(req.body?.id),req.body?.note));}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'client_note_failed'});}
  });
  app.get('/api/operations', async (_req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try {
      const [incidents,humanRequests] = await Promise.all([listIncidents(state.dbPool),countHumanRequests(state.dbPool)]);
      const backlog = await state.dbPool.query(`SELECT status,count(*)::integer AS count
        FROM public.calendar_outbox WHERE status IN ('pending','attention') GROUP BY status`);
      res.json({incidents,backlog:backlog.rows,lastSync:state.lastInboundSyncAt,
        syncStatus:isCalendarPaused()?'suspended_for_reconciliation':state.lastInboundSyncStatus,
        calendarMaintenance:isCalendarPaused(),whatsapp:!!state.online,database:state.dbOnline,humanRequests,
        whatsappSince:state.whatsappSince||null,whatsappError:state.whatsappError||null,whatsappRetryAt:state.whatsappRetryAt||null});
    } catch {res.status(503).json({error:'operations_unavailable'});}
  });
  app.get('/api/live', async (req,res) => {
    if (!state.dbPool) return res.status(503).json({error:'database_unavailable'});
    try {res.json(await readLiveFeed(state.dbPool,typeof req.query.after==='string'?req.query.after:''));}
    catch(error) {res.status(error instanceof TypeError?400:503).json({error:'live_unavailable'});}
  });
  app.post('/api/privacy/request/review',async(req,res)=>{
    try{res.json(await updatePrivacyRequest(state.dbPool,Number(req.body?.requestId),req.body?.status));}
    catch(e){res.status(e instanceof TypeError?400:503).json({error:'privacy_update_failed'});}
  });
  app.get('/api/chats', async (_req,res) => {
    try {res.json({chats:await listChats(state.dbPool)});}
    catch {res.status(503).json({error:'chats_unavailable'});}
  });
  app.get('/api/messages', async (req,res) => {
    try {res.json({messages:await listMessages(state.dbPool,req.query.chatId)});}
    catch (error) {res.status(error instanceof TypeError?400:503).json({error:'messages_unavailable'});}
  });
  app.post('/api/handoff', async(req,res) => {
    try {res.json({ok:true,...await setChatPaused(state.dbPool,req.body?.chatId,req.body?.paused)});}
    catch(error) {res.status(error instanceof TypeError?400:503).json({error:'handoff_failed'});}
  });
  app.post('/api/chats/delete', async(req,res) => {
    try {await deleteChatData(state.dbPool,req.body?.chatId);res.json({ok:true});}
    catch(error) {res.status(error instanceof TypeError?400:503).json({error:'delete_failed'});}
  });
  app.get('/api/ai', async (_req,res) => {
    if (!isAIEnabled()) return res.json({enabled:false,intent:false,info:false});
    try {
      const base=resolveOllamaBase();
      const ctl=new AbortController();const timeout=setTimeout(()=>ctl.abort(),3000);
      try {
        const response=await fetch(base+'/api/tags',{signal:ctl.signal,redirect:'error'});
        if (!response.ok) throw new Error('ollama_unavailable');
        const names=new Set((await response.json()).models?.map(x=>x.name)||[]);
        const present=model=>Boolean(model)&&[...names].some(name=>name===model||name===model+':latest');
        res.json({enabled:true,available:true,
          intent:process.env.AI_INTENT_ENABLED==='1' && present(process.env.OLLAMA_INTENT_MODEL),
          info:present(process.env.OLLAMA_MODEL),models:[...names].slice(0,20)});
      } finally {clearTimeout(timeout);}
    } catch {res.json({enabled:true,available:false,intent:false,info:false});}
  });
  app.get('/api/backups', (_req,res) => {
    try {
      const base=path.resolve(process.env.BACKUP_DIR || '/app/runtime/backups');
      const entries=fs.readdirSync(base).filter(n=>/^synk-\d{8}-\d{6}\.dump$/.test(n))
        .map(n=>({name:n,size:fs.statSync(path.join(base,n)).size}))
        .filter(x=>x.size>0).sort((a,b)=>b.name.localeCompare(a.name)).slice(0,30);
      res.json({backups:entries});
    } catch {res.status(503).json({error:'backup_unavailable'});}
  });
  app.get('/api/backups/download', (req,res) => {
    const name=String(req.query.name||'');
    if (!/^synk-\d{8}-\d{6}\.dump$/.test(name)) return res.sendStatus(400);
    const filename=path.join(path.resolve(process.env.BACKUP_DIR || '/app/runtime/backups'),name);
    try {const info=fs.statSync(filename);if(!info.isFile()||info.size<1)return res.sendStatus(404);
      res.setHeader('Content-Type','application/octet-stream');
      res.setHeader('Content-Disposition',`attachment; filename="${name}"`);
      fs.createReadStream(filename).on('error',()=>res.destroy()).pipe(res);
    } catch {res.sendStatus(404);}
  });
  /** Invia e registra. Un messaggio consegnato resta tale anche se lo storico non si salva. */
  async function deliver(to, message) {
    await actions.sendText(to, message);
    try {
      await state.dbPool.query(`INSERT INTO public.chat_sessions(chat_id,lang,last_active_at)
        VALUES($1,'it',now()) ON CONFLICT(chat_id) DO UPDATE SET last_active_at=now()`,[to]);
      await state.dbPool.query(`INSERT INTO public.chat_messages(chat_id,direction,body)
        VALUES($1,'out',$2)`,[to,message]);
      return true;
    } catch { return false; }
  }
  const undelivered = (res, error) => (error?.code === 'WHATSAPP_NOT_READY' ? res.status(503).json({ ok: false, error: 'client_not_ready' }) :
    res.status(502).json({ ok: false, error: error?.outcome === 'unknown' ? 'delivery_unknown' : 'send_failed' }));
  app.post('/api/appointments/notify', async (req, res) => {
    let notice;
    try { notice = await buildNotice(state.dbPool, { id: req.body?.id, kind: req.body?.kind }); }
    catch (error) { return res.status(error.status || 503).json({ ok: false, error: error.status ? error.code : 'notice_unavailable' }); }
    if (!state.online || typeof actions?.sendText !== 'function') return res.status(503).json({ ok: false, error: 'client_not_ready' });
    try { return res.json({ ok: true, recorded: await deliver(notice.chatId, notice.text) }); }
    catch (error) { return undelivered(res, error); }
  });
  app.post('/api/send', async (req, res) => {
    const to = typeof req.body?.to === 'string' ? req.body.to.trim() : '';
    const rawMessage = req.body?.message ?? req.body?.msg;
    const message = typeof rawMessage === 'string' ? rawMessage.trim() : '';
    if (!/^\d{5,20}@c\.us$/i.test(to)) return res.status(400).json({ ok: false, error: 'invalid_to_format' });
    if (!message) return res.status(400).json({ ok: false, error: 'missing_message' });
    if (message.length > 4000) return res.status(413).json({ ok: false, error: 'message_too_long' });
    if (!state.online || typeof actions?.sendText !== 'function') return res.status(503).json({ ok: false, error: 'client_not_ready' });
    try {
      // Only explicit operator takeover pauses the bot. Booking notifications must not.
      if (req.body?.handoff === true) await setChatPaused(state.dbPool, to, true);
      return res.json({ ok: true, recorded: await deliver(to, message) });
    } catch (error) { return undelivered(res, error); }
  });
  app.use((err, _req, res, _next) => {
    const status = err.type === 'entity.too.large' ? 413 : 400;
    res.status(status).json({ ok: false, error: status === 413 ? 'body_too_large' : 'invalid_json' });
  });
  return app;
}

export async function startAdminServer(state, actions) {
  const port = Number(process.env.ADMIN_PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ADMIN_PORT non valida');
  const host = process.env.ADMIN_HOST || '127.0.0.1';
  const app = createAdminApp(state, actions);
  return await new Promise((resolve, reject) => {
    const server = app.listen(port, host, () => resolve(server));
    server.once('error', reject);
  });
}
