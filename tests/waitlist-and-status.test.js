import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkCalendarSlot } from '../src/services/calendar-guard.js';
import { pruneWaitlist, offerVerifiedSlot } from '../src/services/waitlist/waitlist.js';

test('calendar slot guard rejects malformed provider success payload instead of treating it as free',async()=>{
  const db={query:async()=>({rows:[{email:'pro@example.com'}]})};
  for(const response of [null,{}, {data:{}}, {data:{items:null}}]){
    const calendar={events:{list:async()=>response}};
    await assert.rejects(checkCalendarSlot({db,calendar,
      request:{professionalId:1,start:'2026-12-14T09:00:00Z',end:'2026-12-14T09:30:00Z'},
      defaultCalendarId:'salon@example.com'}),/calendar_response_invalid/);
  }
});

test('expired waiting-list offers are reopened while consent still holds',async()=>{
  const sql=[];
  const db={query:async query=>{sql.push(query);return {rowCount:1};}};
  await pruneWaitlist(db);
  assert.match(sql[0],/status='offered'/);
  assert.match(sql[0],/SET status=CASE WHEN w\.expires_at<=now\(\) THEN 'expired' ELSE 'active' END/);
  assert.match(sql[0],/NOT EXISTS/);
  assert.match(sql[1],/status IN \('active','offered'\)/);
});

test('waitlist does not notify twice for a duplicate slot and resets request',async()=>{
  const future=new Date(Date.now()+86_400_000).toISOString();
  const end=new Date(Date.now()+87_000_000).toISOString();
  const queries=[];let notified=0;
  const db={query:async sql=>{
    queries.push(sql);
    if(sql.includes('FROM public.waitlist_requests'))return {rows:[{request_id:4,chat_id:'393331234567@c.us'}]};
    if(sql.includes('SET status=\'offered\''))return {rowCount:1};
    if(sql.includes('INSERT INTO public.waitlist_offers'))return {rowCount:0};
    return {rowCount:1};
  }};
  const result=await offerVerifiedSlot({db,start:future,end,professionalId:1,serviceId:2,
    verifyAvailability:async()=>true,notify:async()=>{notified++;}});
  assert.deepEqual(result,{offered:0});
  assert.equal(notified,0);
  assert.ok(queries.some(sql=>sql.includes("SET status='active'")));
});

test('dashboard status changes validate external Calendar and forbid unsafe cancellation reactivation',()=>{
  const source=fs.readFileSync(new URL('../dashboard/api/router.php',import.meta.url),'utf8');
  const start=source.indexOf("if ($route === 'db_appointment_cancel')");
  const end=source.indexOf("if ($route === 'db_appointment_delete')",start);
  const block=source.slice(start,end);
  assert.ok(start>0 && end>start);
  assert.match(block,/Cannot reactivate a cancelled appointment/);
  assert.match(block,/assert_external_calendar_available\(/);
  assert.match(block,/pg_advisory_xact_lock/);
});

test('waitlist slot validation rejects malformed or excessive dates before using the DB',async()=>{
  const {verifyReleasedSlot}=await import('../src/services/waitlist/availability.js');
  const db={query:async()=>{throw new Error('must not query DB for malformed slot');}};
  const goodStart=new Date(Date.now()+3_600_000).toISOString();
  const tooLateEnd=new Date(Date.now()+30*3_600_000).toISOString();
  for(const [start,end] of [
    ['bad',goodStart],
    [goodStart,'invalid'],
    [goodStart,tooLateEnd],
  ]) {
    assert.equal(await verifyReleasedSlot({db,start,end,professionalId:1,professionalEmail:'pro@example.com'}),false);
  }
  assert.equal(await verifyReleasedSlot({db,start:goodStart,end:tooLateEnd,
    professionalId:'abc',professionalEmail:'pro@example.com'}),false);
});
