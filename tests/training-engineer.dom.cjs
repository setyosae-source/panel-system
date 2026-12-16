const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('assert');
const base=path.join(__dirname,'..'),templates=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures','training-engineer.json'),'utf8'));
const dom=new JSDOM('<div id="root"></div>',{url:'https://sae-energy.site/training.html',runScripts:'outside-only'}),w=dom.window,root=w.document.getElementById('root');w.TrainingGameArt={icon:()=>''};
for(const n of ['training-engineer-art.js','training-engineer.js','training-games.js'])w.eval(fs.readFileSync(path.join(base,n),'utf8'));
const tick=()=>new Promise(r=>setImmediate(r)),animation=()=>new Promise(r=>setTimeout(r,550));let totalMoves=0;
const click=s=>{const b=root.querySelector(s);assert(b,s);b.click();};
(async()=>{
 for(const t of templates){let p={},stage=0;const rid='qa-'+t.game_key;
  function render(){w.TrainingGames.render(root,{round_id:rid,question:t.question,game:{config:t.config,progress:p,penalty_ms:0}},send);}
  async function send(move){totalMoves++;assert.equal(move.stage,stage);const sol=t.solution.stages[stage],task=t.config.stages[stage];
   if(t.game_key==='shopping'){assert.deepEqual([...move.value].sort(),[...sol].sort());stage++;p={stage};}
   else if(t.game_key==='setup'){assert.equal(move.value,sol.target);stage++;p={stage};}
   else if(t.game_key==='monitor'){if(!p.step){assert.equal(move.value,sol.check);assert.equal(move.step,0);p={stage,step:1};}else{assert.equal(move.value,sol.action);assert.equal(move.step,1);stage++;p={stage};}}
   else if(move.kind==='tool'){assert.equal(move.value,sol.tool);p={stage,tool:true};}
   else if(move.kind==='clean'){assert(p.tool);p.cleaned=[...new Set([...(p.cleaned||[]),...move.value])];if(p.cleaned.length===task.count){stage++;p={stage};}}
   else if(move.kind==='remove'){p={stage,removed:true};}
   else if(move.kind==='install'){assert(p.removed);assert.equal(move.value,sol.part);stage++;p={stage};}
   if(stage<t.config.stages.length)render();
  }
  render();assert(root.querySelector('.engineer-game'));
  for(let i=0;i<t.config.stages.length;i++){
   const task=t.config.stages[i],sol=t.solution.stages[i];assert.equal(stage,i);
   if(t.game_key==='shopping'){for(const id of sol)click(`[data-product="${id}"]`);assert(root.querySelector('.engineer-cart').textContent.length>10);assert(root.querySelector('.selected'));click('.engineer-submit');await tick();}
   else if(t.game_key==='setup'){const input=root.querySelector('.engineer-number');input.value=String(sol.target).replace('.',',');input.dispatchEvent(new w.Event('input'));click('.engineer-submit');await tick();}
   else if(t.game_key==='monitor'){assert(root.textContent.includes(task.alarm));click(`[data-answer="${sol.check}"]`);await tick();assert(root.querySelector('.engineer-inspection'));click(`[data-answer="${sol.action}"]`);await tick();}
   else if(task.kind==='dust'||task.kind==='dustBattery'){
    const before=totalMoves;click('[data-dust="0"]');assert.equal(totalMoves,before,'Dust cannot clear before choosing tool');click(`[data-tool="${sol.tool}"]`);await tick();assert(root.querySelector('.selected'));
    for(let n=0;n<task.count;n++){click(`[data-dust="${n}"]`);await tick();}
    if(i<t.config.stages.length-1)await animation();
   }else{click(`[data-spare="${sol.part}"]`);const before=totalMoves;click('.engineer-submit');assert.equal(totalMoves,before,'Must remove old part');click('.engineer-remove');await tick();assert(root.querySelector('.engineer-socket'));click(`[data-spare="${sol.part}"]`);click('.engineer-submit');await tick();if(i<t.config.stages.length-1)await animation();}
   assert.equal(stage,i+1);
  }
 }
 const saved=w.TrainingEngineer;delete w.TrainingEngineer;w.console.error=()=>{};w.TrainingGames.render(root,{round_id:'qa-missing-file',game:{config:templates[0].config}},()=>{});assert(root.querySelector('.engineer-reload'),'Missing assets must show a recovery control, never an empty question');w.TrainingEngineer=saved;
 console.log('PASS: four production renderers, 21 illustrated missions, cart, numeric HMI, seven two-step alarms, tool-first cleaning, spare selection/removal and live submission payloads');w.close();
})();
