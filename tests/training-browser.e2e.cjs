// Real public/participant flow; synthetic trainer API responses for UI/report coverage.
// The existing trainer authentication is independently exercised by training-api.e2e.cjs.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PDFDocument}=require('../vendor/pdf-lib-1.17.1.min.js');
const base=process.env.TRAINING_BASE_URL||'https://sae-energy.site',fixture=process.env.TRAINING_E2E_SESSION||'';
(async()=>{
 const browser=await chromium.launch();const errors=[];fs.mkdirSync('test-results',{recursive:true});
 const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 assert.equal((await p.goto(base+'/training.html')).status(),200);
 await p.locator('#registration').waitFor({timeout:45000});assert.match(await p.locator('#customer').textContent(),/SK Plasma/);
 const publicSession=await ctx.request.post('https://sswslwddemackxrrbpre.supabase.co/functions/v1/training-api',{data:{action:'public'}});assert(publicSession.ok());assert.equal((await publicSession.json()).question_count,15);
 assert(await p.locator('header img').evaluate(im=>im.complete&&im.naturalWidth>0));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 assert.equal(await p.locator('#trainerView, #loginForm, #trainerLink, #dashboard').count(),0);
 assert.equal(await p.locator('script[src*="qrcode"], script[src*="pdf-lib"]').count(),0);
 const legacy=await ctx.newPage();await legacy.goto(base+'/training.html?trainer=1&session=skpi-i7267');
 await legacy.waitForURL('**/training-trainer.html?session=skpi-i7267');
 await legacy.locator('#loginForm').waitFor();assert.equal(await legacy.locator('#registration').count(),0);await legacy.close();
 await p.screenshot({path:'test-results/mobile.png',fullPage:true});console.log('PASS separate participant page, no trainer controls/libraries, legacy trainer redirect, SAE logo, mobile layout');
 if(fixture){
  assert(fixture.startsWith('e2e-'));await p.goto(base+'/training.html?session='+fixture+'&code=E2ETEST1');
  await p.locator('#registration').waitFor();await p.locator('#name').fill('Browser E2E Participant');
  await p.locator('#department').fill('QA Training');await p.locator('#registerForm button').click();
  await p.locator('#startTest').waitFor({timeout:45000});await p.locator('#startTest').click();
  await p.locator('.question').first().waitFor();assert.equal(await p.locator('.question').count(),15);
  await p.locator('input[name="q1"][value="0"]').check();
  await p.locator('#saveStatus').filter({hasText:'Tersimpan di server'}).waitFor({timeout:45000});
  await p.reload();await p.locator('.question').first().waitFor();assert(await p.locator('input[name="q1"][value="0"]').isChecked());
  for(let i=2;i<=15;i++)await p.locator('input[name="q'+i+'"][value="'+(i%4)+'"]').check();
  await p.locator('#submitTest').click();await p.locator('#introTitle').filter({hasText:'Pre-test selesai'}).waitFor({timeout:45000});
  console.log('PRE_SUBMITTED_WAITING_POST');
  await p.locator('#startTest').waitFor({timeout:300000});await p.locator('#startTest').click();
  await p.locator('.question').first().waitFor();assert.equal(await p.locator('.question').count(),15);
  for(let i=1;i<=15;i++)await p.locator('input[name="q'+i+'"][value="'+(i%4)+'"]').check();
  await p.locator('#submitTest').click();await p.locator('#introTitle').filter({hasText:'Post-test selesai'}).waitFor({timeout:45000});
  assert.equal(await p.locator('#ownResults .metric').count(),3);await p.screenshot({path:'test-results/participant-results.png',fullPage:true});
  console.log('PASS LIVE registration, pre-test, autosave, refresh/resume, post-test and scores');
 }
 // Exercise participant controls without any trainer DOM or trainer credential headers.
 await ctx.addInitScript(()=>localStorage.setItem('sae_secure_session_v1','synthetic-unused-trainer-session'));
 const cp=await ctx.newPage();cp.on('pageerror',e=>errors.push(e.message));cp.on('dialog',dialog=>dialog.accept());
 let registered=false,participantPhase='pre';const attempts=[];
 const questions=Array.from({length:15},(_,i)=>({id:i+1,topic:'Training',question:'Soal '+(i+1),options:['A','B','C','D']}));
 await cp.route('**/functions/v1/training-api',route=>{
  const req=route.request(),b=req.postDataJSON();assert.equal(req.headers()['x-panel-session'],undefined);
  if(b.action==='register'){assert.equal(b.join_code,'TESTJOIN');registered=true;}
  if(b.action==='start'&&!attempts.some(a=>a.phase===participantPhase))attempts.push({phase:participantPhase,started_at:new Date().toISOString(),deadline:new Date(Date.now()+600000).toISOString(),answers:{},submitted_at:null,score:null});
  if(b.action==='save'||b.action==='submit'){const a=attempts.find(a=>a.phase===b.phase);a.answers=b.answers;if(b.action==='submit'){a.submitted_at=new Date().toISOString();a.score=b.phase==='pre'?40:80;}}
  const active=attempts.some(a=>a.phase===participantPhase&&!a.submitted_at);
  return route.fulfill({json:{session:{id:'synthetic-participant',title:'UPS & Rectifier CEG',customer:'PT SK Plasma Core Indonesia',project_no:'I-7267',phase:participantPhase,duration_minutes:20},question_count:15,server_time:new Date().toISOString(),...(registered?{participant:{id:'synthetic-person',name:'Peserta Simulasi',department:'QA'},attempts,questions:active?questions:[]}: {})}});
 });
 await cp.goto(base+'/training.html?session=synthetic-participant&code=TESTJOIN');await cp.locator('#registration').waitFor();
 assert.equal(await cp.locator('#joinCode').inputValue(),'TESTJOIN');
 await cp.locator('#name').fill('Peserta Simulasi');await cp.locator('#department').fill('QA');await cp.locator('#registerForm button').click();
 await cp.locator('#startTest').waitFor();assert.match(await cp.locator('#introText').textContent(),/15 soal/);await cp.locator('#startTest').click();await cp.locator('.question').first().waitFor();
 await cp.locator('input[name="q1"][value="1"]').check();await cp.locator('#submitTest').click();
 await cp.locator('#introTitle').filter({hasText:'Pre-test selesai'}).waitFor();participantPhase='post';
 await cp.locator('#startTest').waitFor();await cp.locator('#startTest').click();await cp.locator('.question').first().waitFor();
 await cp.locator('input[name="q1"][value="1"]').check();await cp.locator('#submitTest').click();
 await cp.locator('#introTitle').filter({hasText:'Post-test selesai'}).waitFor();assert.equal(await cp.locator('#ownResults .metric').count(),3);
 console.log('PASS 15-question participant assessment, registration, pre/post controls, results, code preservation and no trainer session header');
 await cp.close();
 await ctx.close();
 const trainer=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),d=await trainer.newPage();
 d.on('pageerror',e=>errors.push(e.message));d.on('dialog',dialog=>dialog.accept());
 const participants=Array.from({length:75},(_,i)=>({id:'synthetic-'+i,name:'Peserta Pengujian '+(i+1),department:'Engineering & Maintenance',attempts:[{phase:'pre',score:40,submitted_at:new Date().toISOString()},{phase:'post',score:80,submitted_at:new Date().toISOString()}]}));
 let phase='closed';
 await d.route('**/functions/v1/training-api',route=>{
  const b=route.request().postDataJSON();
  if(b.action==='login')return route.fulfill({json:{token:'synthetic-only',user:{name:'UI Test',role:'admin'}}});
  if(b.action==='configure')phase=b.phase;
  return route.fulfill({json:{session:{id:'synthetic',title:'UPS & Rectifier CEG',customer:'PT SK Plasma Core Indonesia',project_no:'I-7267',phase,duration_minutes:20},participants,join_code:'MOCKCODE',question_count:15,server_time:new Date().toISOString()}});
 });
 await d.goto(base+'/training-trainer.html');assert.equal(await d.locator('#participantView, #registerForm, #examForm').count(),0);await d.locator('#customer').filter({hasText:'SK Plasma'}).waitFor({timeout:45000});await d.locator('#username').fill('synthetic-trainer');await d.locator('#password').fill('synthetic-ui-only');
 await d.locator('#loginForm button').click();await d.locator('#dashboard').waitFor();
 assert.equal(await d.locator('#resultRows tr').count(),75);assert.equal(await d.locator('#qr svg').count(),1);
 const join=new URL(await d.locator('#joinLink').getAttribute('href'));assert.equal(join.pathname,'/training.html');assert.equal(join.searchParams.get('code'),'MOCKCODE');assert.equal(join.searchParams.has('trainer'),false);
 await d.locator('#phase').selectOption('pre');await d.locator('#phaseForm button').click();await d.locator('#phaseBadge').filter({hasText:'Pre-test dibuka'}).waitFor();
 await d.locator('#phase').selectOption('finished');await d.locator('#phaseForm button').click();await d.locator('#phaseBadge').filter({hasText:'Training selesai'}).waitFor();
 assert.equal(await d.locator('#phaseForm button').textContent(),'Buka ulang tahap test');
 await d.locator('#phase').selectOption('pre');await d.locator('#phaseForm button').click();await d.locator('#phaseBadge').filter({hasText:'Pre-test dibuka'}).waitFor();
 assert.equal(await d.locator('#resultRows tr').count(),75);
 console.log('PASS reopen finished trainer session and preserve existing result rows');
 const qrWait=d.waitForEvent('download');await d.locator('#downloadQr').click();await(await qrWait).saveAs('test-results/qr.svg');assert.match(fs.readFileSync('test-results/qr.svg','utf8'),/<svg/);
 const pdfWait=d.waitForEvent('download');await d.locator('#downloadPdf').click();await(await pdfWait).saveAs('test-results/report.pdf');
 const bytes=fs.readFileSync('test-results/report.pdf');assert.equal(bytes.subarray(0,4).toString(),'%PDF');
 const doc=await PDFDocument.load(bytes);assert(doc.getPageCount()>=3);assert.equal(Math.round(doc.getPage(0).getWidth()),595);
 await d.screenshot({path:'test-results/trainer.png',fullPage:true});
 console.log('PASS synthetic trainer UI, phase control, 75 live rows, QR download, A4 PDF ('+doc.getPageCount()+' pages)');
 assert.deepEqual(errors,[]);await browser.close();console.log('PASS no browser JavaScript errors');
})().catch(e=>{console.error(e);process.exitCode=1;});
