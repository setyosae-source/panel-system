// Real public/participant flow; synthetic trainer API responses for UI/report coverage.
// The existing trainer authentication is independently exercised by training-api.e2e.cjs.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs');
const {PDFDocument}=require('../vendor/pdf-lib-1.17.1.min.js');
const base='https://sae-energy.site',fixture=process.env.TRAINING_E2E_SESSION||'';
(async()=>{
 const browser=await chromium.launch();const errors=[];fs.mkdirSync('test-results',{recursive:true});
 const ctx=await browser.newContext({viewport:{width:390,height:844},acceptDownloads:true});
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
 assert.equal((await p.goto(base+'/training.html')).status(),200);
 await p.locator('#registration').waitFor({timeout:45000});assert.match(await p.locator('#customer').textContent(),/SK Plasma/);
 assert(await p.locator('header img').evaluate(im=>im.complete&&im.naturalWidth>0));
 assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.screenshot({path:'test-results/mobile.png',fullPage:true});console.log('PASS public page, SAE logo, mobile layout');
 if(fixture){
  assert(fixture.startsWith('e2e-'));await p.goto(base+'/training.html?session='+fixture+'&code=E2ETEST1');
  await p.locator('#registration').waitFor();await p.locator('#name').fill('Browser E2E Participant');
  await p.locator('#department').fill('QA Training');await p.locator('#registerForm button').click();
  await p.locator('#startTest').waitFor({timeout:45000});await p.locator('#startTest').click();
  await p.locator('.question').first().waitFor();assert.equal(await p.locator('.question').count(),30);
  await p.locator('input[name="q1"][value="0"]').check();
  await p.locator('#saveStatus').filter({hasText:'Tersimpan di server'}).waitFor({timeout:45000});
  await p.reload();await p.locator('.question').first().waitFor();assert(await p.locator('input[name="q1"][value="0"]').isChecked());
  for(let i=2;i<=30;i++)await p.locator('input[name="q'+i+'"][value="'+(i%4)+'"]').check();
  await p.locator('#submitTest').click();await p.locator('#introTitle').filter({hasText:'Pre-test selesai'}).waitFor({timeout:45000});
  console.log('PRE_SUBMITTED_WAITING_POST');
  await p.locator('#startTest').waitFor({timeout:300000});await p.locator('#startTest').click();
  await p.locator('.question').first().waitFor();assert.equal(await p.locator('.question').count(),30);
  for(let i=1;i<=30;i++)await p.locator('input[name="q'+i+'"][value="'+(i%4)+'"]').check();
  await p.locator('#submitTest').click();await p.locator('#introTitle').filter({hasText:'Post-test selesai'}).waitFor({timeout:45000});
  assert.equal(await p.locator('#ownResults .metric').count(),3);await p.screenshot({path:'test-results/participant-results.png',fullPage:true});
  console.log('PASS LIVE registration, pre-test, autosave, refresh/resume, post-test and scores');
 }
 await ctx.close();
 const trainer=await browser.newContext({viewport:{width:1440,height:1000},acceptDownloads:true}),d=await trainer.newPage();
 d.on('pageerror',e=>errors.push(e.message));d.on('dialog',dialog=>dialog.accept());
 const participants=Array.from({length:75},(_,i)=>({id:'synthetic-'+i,name:'Peserta Pengujian '+(i+1),department:'Engineering & Maintenance',attempts:[{phase:'pre',score:40,submitted_at:new Date().toISOString()},{phase:'post',score:80,submitted_at:new Date().toISOString()}]}));
 let phase='closed';
 await d.route('**/functions/v1/training-api',route=>{
  const b=route.request().postDataJSON();
  if(b.action==='login')return route.fulfill({json:{token:'synthetic-only',user:{name:'UI Test',role:'admin'}}});
  if(b.action==='configure')phase=b.phase;
  return route.fulfill({json:{session:{id:'synthetic',title:'UPS & Rectifier CEG',customer:'PT SK Plasma Core Indonesia',project_no:'I-7267',phase,duration_minutes:20},participants,join_code:'MOCKCODE',question_count:30,server_time:new Date().toISOString()}});
 });
 await d.goto(base+'/training.html?trainer=1');await d.locator('#customer').filter({hasText:'SK Plasma'}).waitFor({timeout:45000});await d.locator('#username').fill('synthetic-trainer');await d.locator('#password').fill('synthetic-ui-only');
 await d.locator('#loginForm button').click();await d.locator('#dashboard').waitFor();
 assert.equal(await d.locator('#resultRows tr').count(),75);assert.equal(await d.locator('#qr svg').count(),1);
 assert.match(await d.locator('#joinLink').getAttribute('href'),/code=MOCKCODE/);
 await d.locator('#phase').selectOption('pre');await d.locator('#phaseForm button').click();await d.locator('#phaseBadge').filter({hasText:'Pre-test dibuka'}).waitFor();
 const qrWait=d.waitForEvent('download');await d.locator('#downloadQr').click();await(await qrWait).saveAs('test-results/qr.svg');assert.match(fs.readFileSync('test-results/qr.svg','utf8'),/<svg/);
 const pdfWait=d.waitForEvent('download');await d.locator('#downloadPdf').click();await(await pdfWait).saveAs('test-results/report.pdf');
 const bytes=fs.readFileSync('test-results/report.pdf');assert.equal(bytes.subarray(0,4).toString(),'%PDF');
 const doc=await PDFDocument.load(bytes);assert(doc.getPageCount()>=3);assert.equal(Math.round(doc.getPage(0).getWidth()),595);
 await d.screenshot({path:'test-results/trainer.png',fullPage:true});
 console.log('PASS synthetic trainer UI, phase control, 75 live rows, QR download, A4 PDF ('+doc.getPageCount()+' pages)');
 assert.deepEqual(errors,[]);await browser.close();console.log('PASS no browser JavaScript errors');
})().catch(e=>{console.error(e);process.exitCode=1;});
