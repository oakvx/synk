import {readBackupStatus} from './backup-status.js';

export function buildOnboardingStatus({state = {}, catalog = null, backup = {status:'missing'}, calendarPaused = false, now = Date.now()} = {}) {
  const steps = [];
  const add = (id,status,title,help,page = null) => steps.push({id,status,title,help,page});
  const db = state.dbOnline === true;
  add('database',db ? 'done' : state.dbOnline === false ? 'attention' : 'unknown','Database',
    db ? 'Risponde.' : 'Non risponde. Apri INSTALLA_SYNK e scegli Diagnostica. Non cancellare i volumi Docker: dentro c\'è l\'agenda.');
  const license = state.licenseStatus;
  add('activation',license === 'valid' ? 'done' : license === 'invalid' || license === 'temporary_read_failure' ? 'attention' : 'unknown','Licenza',
    license === 'valid' ? 'Valida per questo computer.' : 'Non è valida per questo computer. Chiedi un nuovo file di attivazione a chi ti ha installato synk.');
  const counts = catalog && ['services','professionals','assignments','opening_days','unassigned_services'].every(key => catalog[key] !== null && catalog[key] !== undefined && Number.isInteger(Number(catalog[key])) && Number(catalog[key]) >= 0);
  const configured = counts && Number(catalog.services) > 0 && Number(catalog.professionals) > 0 && Number(catalog.assignments) > 0 && Number(catalog.opening_days) > 0 && Number(catalog.unassigned_services) === 0;
  add('catalog',!counts || !db ? 'unknown' : configured ? 'done' : 'todo','Servizi, squadra e orari',
    configured && db ? 'Ogni servizio ha almeno una persona che lo fa.' : 'In Attività servono almeno un servizio, una persona e un giorno di apertura. Ogni servizio deve avere qualcuno che lo fa.','catalog');
  add('whatsapp',state.online === true ? 'done' : 'todo','WhatsApp',
    state.online === true ? 'Collegato.' : 'Inquadra il codice con il telefono dell’attività: WhatsApp, Dispositivi collegati, Collega un dispositivo.','chats');
  const syncAt = typeof state.lastInboundSyncAt === 'number' ? state.lastInboundSyncAt : Date.parse(state.lastInboundSyncAt);
  const fresh = Number.isFinite(syncAt) && syncAt <= now && now - syncAt <= 6 * 60000;
  const synced = !calendarPaused && state.lastInboundSyncStatus === 'ok' && fresh;
  add('calendar',calendarPaused ? 'attention' : synced ? 'done' : 'todo','Google Calendar',
    calendarPaused ? 'L\'agenda è sospesa dopo un ripristino. La riattiva l\'assistenza.' : synced ? 'Lette le ultime modifiche. Per il collaudo crea, sposta e annulla un appuntamento di prova.' :
      'Non riesco ancora a leggerlo. Controlla che ogni calendario sia condiviso con l\'indirizzo di synk, con il permesso di modificare gli eventi.','overview');
  add('backup',backup.status === 'recent' ? 'done' : ['stale','invalid','unavailable'].includes(backup.status) ? 'attention' : 'todo','Copie di sicurezza',
    backup.status === 'recent' ? 'C\'è una copia recente. Non prova che si riesca a ripristinare: fai una prova prima di aprire ai clienti.' : backup.status === 'stale' ? 'L\'ultima copia ha più di 36 ore. Lascia acceso il computer: si fa da sola.' :
      'Ancora nessuna copia. La prima si crea da sola entro un giorno.','settings');
  const completed = steps.filter(step => step.status === 'done').length;
  return {schema:1,checkedAt:new Date(now).toISOString(),completed,total:steps.length,automaticChecksComplete:completed === steps.length,productionReady:false,
    nextStep:steps.find(step => step.status !== 'done')?.id || null,steps};
}

export async function readOnboardingStatus({state, calendarPaused = false, backupDirectory, now = Date.now()} = {}) {
  let catalog = null;
  if (state?.dbOnline === true && state.dbPool) try {
    const result = await state.dbPool.query({text:`SELECT
      (SELECT count(*) FROM public.services WHERE is_active) AS services,
      (SELECT count(*) FROM public.professionals WHERE is_active) AS professionals,
      (SELECT count(*) FROM public.professional_services ps JOIN public.services s USING(service_id)
        JOIN public.professionals p USING(professional_id) WHERE s.is_active AND p.is_active) AS assignments,
      (SELECT count(*) FROM public.salon_business_hours WHERE NOT is_closed AND open_time IS NOT NULL AND close_time > open_time) AS opening_days,
      (SELECT count(*) FROM public.services s WHERE s.is_active AND NOT EXISTS(
        SELECT 1 FROM public.professional_services ps JOIN public.professionals p USING(professional_id)
        WHERE ps.service_id=s.service_id AND p.is_active)) AS unassigned_services`,query_timeout:3000});
    catalog = result.rows[0];
  } catch { /* Unknown is not success; SQL/provider details never reach the UI. */ }
  return buildOnboardingStatus({state,catalog,calendarPaused,now,backup:readBackupStatus({directory:backupDirectory,now})});
}
