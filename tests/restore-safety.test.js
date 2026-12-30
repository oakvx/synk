import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { overlapsBusyEvents, validateSlotRequest } from '../src/services/calendar-guard.js';
const read = p => fs.readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('old routes cannot acknowledge booking writes when normalized outbox is bypassed',()=>{
  const php=read('dashboard/api/router.php');
  assert.match(php,/legacy_booking_write_disabled_use_gestione_appuntamenti/);
  assert.match(php,/],410\);/);
});
test('restore scripts recover from a pre-restore error but avoid an automatic restart after pg_restore',()=>{
 const restore=read('strumenti/ripristina.ps1');
 assert.match(restore,/\$servicesStopped -and -not \$restoreAttempted/);
 assert.match(restore,/\$restoreAttempted=\$true/);
 assert.match(restore,/elseif \(\$restoreAttempted\)/);
});
test('updater checks web dashboard in addition to bot health',()=>{
 const update=read('strumenti/aggiorna.ps1');
 assert.match(update,/127\.0\.0\.1:3000\/health/);
 assert.match(update,/127\.0\.0\.1:8080\//);
});
test('Calendar busy matching includes an all-day blocker and ignores non-busy events',()=>{
 const range={start:'2026-10-26T08:00:00.000Z',end:'2026-10-26T09:00:00.000Z'};
 assert.equal(overlapsBusyEvents([{id:'a',start:{date:'2026-10-26'},end:{date:'2026-10-27'}}],range),true);
 assert.equal(overlapsBusyEvents([{status:'cancelled',start:{date:'2026-10-26'},end:{date:'2026-10-27'}}],range),false);
 assert.equal(overlapsBusyEvents([{transparency:'transparent',start:{date:'2026-10-26'},end:{date:'2026-10-27'}}],range),false);
 assert.throws(()=>validateSlotRequest({professionalId:3,start:range.end,end:range.start}),/invalid_calendar_slot/);
});
