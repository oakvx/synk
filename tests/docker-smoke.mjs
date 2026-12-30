import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8'}).trim();
const name='synk-smoke-'+crypto.randomBytes(5).toString('hex');
let container,phones;
const port=(id,inner)=>JSON.parse(docker('inspect',id))[0].NetworkSettings.Ports[inner+'/tcp'][0].HostPort;
try{
  container=docker('run','-d','--name',name,'-p','127.0.0.1::80','-p','127.0.0.1::8081','-e','DASHBOARD_PASSWORD=synthetic-smoke-password','synk-ci-dashboard');
  const base='http://127.0.0.1:'+port(container,80);
  let login;
  for(let attempt=0;attempt<40;attempt++){
    try{login=await fetch(base+'/');if(login.status===200)break;}catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.equal(login?.status,200,'Apache/login did not become ready');
  const html=await login.text();assert.match(html,/Accedi a synk/);
  const cookie=login.headers.getSetCookie()[0].split(';')[0];
  const csrf=html.match(/name="csrf" value="([a-f0-9]+)"/)[1];
  for(const path of ['/.env','/package.json','/deploy/session.php','/dashboard/api/router.php','/dashboard/view.html','/setup/config.json','/dashboard/phone.php','/dashboard/phone.html']){
    const response=await fetch(base+path,{redirect:'manual'});assert.ok([403,404].includes(response.status),'Public private path: '+path);
  }
  assert.equal((await fetch(base+'/dashboard/assets/app.css')).status,200);
  for(const path of ['/assets/logo.svg','/assets/synk.svg','/assets/onest.woff2','/dashboard/assets/theme.js','/dashboard/assets/island.js']){
    assert.equal((await fetch(base+path)).status,200,'Missing public asset: '+path);
  }
  assert.equal((await fetch(base+'/?route=db_catalog')).status,401);
  assert.equal((await fetch(base+'/bridge.php?path=%2Fstatus')).status,401);
  assert.equal((await fetch(base+'/',{method:'POST',headers:{Cookie:cookie},body:new URLSearchParams({password:'synthetic-smoke-password'})})).status,403);
  const auth=await fetch(base+'/',{method:'POST',redirect:'manual',headers:{Cookie:cookie},body:new URLSearchParams({password:'synthetic-smoke-password',csrf})});
  assert.equal(auth.status,303);
  const session=auth.headers.getSetCookie()[0].split(';')[0];
  assert.equal((await fetch(base+'/',{headers:{Cookie:session}})).status,403,'Missing production license must fail closed');
  // I telefoni hanno un ingresso loro. Di serie risponde 404 a tutto; aperto, porta solo a dashboard/phone.php.
  assert.equal((await fetch('http://127.0.0.1:'+port(container,8081)+'/')).status,404,'Phones door must be closed by default');
  phones=docker('run','-d','--name',name+'-phones','-p','127.0.0.1::8081','-e','SYNK_PHONES=1','-e','DASHBOARD_PASSWORD=synthetic-smoke-password','synk-ci-dashboard');
  const door='http://127.0.0.1:'+port(phones,8081);
  let asset;
  for(let attempt=0;attempt<40;attempt++){
    try{asset=await fetch(door+'/dashboard/assets/phone.js');if(asset.status===200)break;}catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  assert.equal(asset?.status,200,'Phones door did not become ready');
  for(const path of ['/dashboard.php','/bridge.php','/bridge.php?path=%2Fstatus','/dashboard/phone.php','/dashboard/api/team.php','/dashboard/view.html','/dashboard/phone.html','/dashboard/assets/settings.js','/dashboard/assets/app.js','/deploy/session.php','/.env','/package.json']){
    assert.equal((await fetch(door+path,{redirect:'manual'})).status,404,'Reachable from phones: '+path);
  }
  for(const path of ['/','/?r=me','/?route=db_catalog']){
    const response=await fetch(door+path);
    assert.equal(response.status,403,'Without a licence the phones door must fail closed: '+path);
    assert.doesNotMatch(await response.text(),/Accedi a synk/);
  }
  console.log('PASS: Docker Apache/auth/private-file boundary smoke checks. No real provider was contacted.');
}finally{
  for(const id of [container,phones])if(id)docker('rm','-f',id);
}
