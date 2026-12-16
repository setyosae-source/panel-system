const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('assert');
const base=path.join(__dirname,'..');const content=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','training-safety.json'),'utf8'));
const dom=new JSDOM('<div id="game"></div>',{url:'https://sae-energy.site/training.html',runScripts:'outside-only'}),w=dom.window;w.TrainingGameArt={icon:()=>''};
for(const n of ['training-safety.js','training-games.js'])w.eval(fs.readFileSync(path.join(base,n),'utf8'));
const root=w.document.getElementById('game'),moves=[];let stage=0,progress={};
function render(){w.TrainingGames.render(root,{round_id:'qa-safety',question:content.question,game:{config:content.config,progress,penalty_ms:0}},async move=>{moves.push(move);assert.equal(move.stage,stage);assert.deepEqual(JSON.parse(JSON.stringify(move.value)),content.solution.stages[stage]);stage++;progress={stage,feedback:'✓ Tahap selesai'};if(stage<5)render();});}
const click=s=>{const b=root.querySelector(s);assert(b,s);b.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));};
async function check(){click('.safety-check');await new Promise(r=>setImmediate(r));}
(async()=>{
 render();assert.equal(root.querySelectorAll('[data-hazard]').length,4);
 for(const id of content.solution.stages[0])click(`[data-hazard="${id}"]`);assert(root.querySelector('.safety-counter').textContent.includes('4 / 4'));assert.equal(root.querySelectorAll('.safety-found-marks circle').length,4);await check();
 assert.equal(root.querySelectorAll('.safety-option').length,7);for(const id of content.solution.stages[1])click(`[data-pick="${id}"]`);await check();
 assert(root.querySelector('.safety-scenario').textContent.includes('Pekerjaan belum dimulai'));
 assert(root.textContent.includes('Pilih hanya 2 kondisi'));
 assert.equal(root.querySelectorAll('.safety-review .safety-option').length,5);
 for(const id of content.solution.stages[2])click(`[data-pick="${id}"]`);
 assert(root.querySelector('.safety-counter').textContent.includes('2 / 2 kondisi'));
 await check();
 click('[data-pick="stop"]');await check();click('[data-pick="evacuate"]');await check();assert.equal(moves.length,5);
 // Server progress survives a refreshed UI without trusting a client stage.
 progress={stage:3};stage=3;root.dataset.safety='';render();assert(root.textContent.includes('Amankah Disentuh'));assert(!root.querySelector('[data-hazard]'));
 // Selected choices remain visibly distinct despite the global gold button theme.
 const style=w.document.createElement('style');style.textContent='#doorprizeParticipant button:not(.secondary){background:linear-gradient(#fff197,#ffd142);color:#142331}'+fs.readFileSync(path.join(base,'training-safety.css'),'utf8');w.document.head.append(style);root.id='doorprizeParticipant';
 click('[data-pick="stop"]');let picked=root.querySelector('[data-pick="stop"]');assert.equal(picked.getAttribute('aria-pressed'),'true');assert.equal(w.getComputedStyle(picked).backgroundColor,'rgb(7, 60, 86)');assert(root.querySelector('.safety-counter').textContent.includes('Pilihan dicatat'));
 click('[data-pick="touch"]');assert.equal(picked.getAttribute('aria-pressed'),'false');assert.equal(root.querySelector('[data-pick="touch"]').getAttribute('aria-pressed'),'true');
 // Standard games still dispatch through the original renderer.
 const old=w.document.createElement('div');w.document.body.append(old);w.TrainingGames.render(old,{round_id:'qa-legacy',question:'Urutan',game:{config:{kind:'power_path',length:2,nodes:[{id:'battery',label:'Baterai'},{id:'inverter',label:'Inverter'}]},progress:{}}},async()=>{});assert(old.querySelector('.game-path'));
 const oldConfig=JSON.parse(JSON.stringify(content.config));oldConfig.stages[2]={type:'order',label:'Old ordering',prompt:'Old',items:[{id:'scope',label:'Pahami pekerjaan'},{id:'risk',label:'Identifikasi bahaya'}]};
 let changedMove;const changedSend=async move=>{changedMove=move;};
 w.TrainingSafetyGame.render(root,{round_id:'qa-changed-question',game:{config:oldConfig,progress:{stage:2}}},changedSend);click('[data-add="scope"]');
 w.TrainingSafetyGame.render(root,{round_id:'qa-changed-question',game:{config:content.config,progress:{stage:2}}},changedSend);
 assert(root.querySelector('.safety-review'));assert(root.querySelector('.safety-counter').textContent.includes('0 / 2'));
 for(const id of content.solution.stages[2])click(`[data-pick="${id}"]`);click('.safety-check');await new Promise(r=>setImmediate(r));assert.deepEqual(JSON.parse(JSON.stringify(changedMove.value)),content.solution.stages[2]);
 console.log('PASS: five interactive safety stages, APD, clear hazard review, choices, server-stage resume, legacy game compatibility');w.close();
})();
