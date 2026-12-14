// Run against an isolated fixture session only. No production participant data is changed.
// TRAINING_E2E_AUTH_FILE=/private/auth.json node tests/training-api.e2e.cjs
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const endpoint='https://sswslwddemackxrrbpre.supabase.co/functions/v1/training-api';
const auth=JSON.parse(fs.readFileSync(process.env.TRAINING_E2E_AUTH_FILE)),session=process.env.TRAINING_E2E_SESSION||'e2e-training-20261210';
if(!session.startsWith('e2e-'))throw Error('Use an isolated e2e- session');
const token=crypto.randomBytes(32).toString('hex');
async function request(action,body={},trainer=false,ok=true){const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(trainer?{'x-panel-session':auth.token}:{})},body:JSON.stringify({session,action,...body})});const d=await r.json();assert.equal(r.ok,ok,`${action}: ${d.error||r.status}`);return d;}
(async()=>{
 await request('trainer',{},false,false); await request('configure',{phase:'pre',duration_minutes:1},false,false);
 let d=await request('public');const count=d.question_count;assert(count>0);assert.equal(d.join_code,undefined);assert.equal(d.participants,undefined);
 await request('register',{token,name:'Test API',department:'QA',join_code:'WRONG'},false,false);
 await request('register',{token,name:'Test API',department:'QA',join_code:'E2ETEST1'});
 let again=await request('register',{token,name:'Test API',department:'QA',join_code:'E2ETEST1'});assert.equal(again.participant.name,'Test API');
 await request('start',{token},false,false);
 await request('configure',{phase:'pre',duration_minutes:1},true);
 d=await request('start',{token});assert.equal(d.questions.length,count);assert(d.questions.every(q=>!Object.hasOwn(q,'correct_index')));const deadline=d.attempts[0].deadline;
 again=await request('start',{token});assert.equal(again.attempts[0].deadline,deadline);
 await request('save',{token,phase:'pre',answers:{1:99}},false,false);
 await request('save',{token:'x'.repeat(64),phase:'pre',answers:{}},false,false);
 const answers=Object.fromEntries(d.questions.map(q=>[q.id,0]));
 d=await request('save',{token,phase:'pre',answers});assert.equal(d.attempts[0].score,null);assert.deepEqual(d.attempts[0].answers,answers);
 d=await request('submit',{token,phase:'pre',answers,score:100});const first=d.attempts.find(a=>a.phase==='pre');assert(first.submitted_at);assert(first.score>=0&&first.score<=100);assert.notEqual(Number(first.score),100);
 again=await request('submit',{token,phase:'pre',answers:{}});assert.equal(again.attempts.find(a=>a.phase==='pre').score,first.score);
 await request('configure',{phase:'closed',duration_minutes:1},true);
 await request('configure',{phase:'post',duration_minutes:1},true);
 d=await request('start',{token});assert.equal(d.questions.length,count);assert.equal(d.attempts.length,2);
 d=await request('submit',{token,phase:'post',answers});assert(d.attempts.every(a=>a.submitted_at));
 await request('configure',{phase:'pre',duration_minutes:1},true,false);
 d=await request('trainer',{},true);assert.equal(d.participants.filter(p=>p.name==='Test API').length,1);assert.equal(d.participants.find(p=>p.name==='Test API').attempts.length,2);
 console.log('PASS: auth boundaries, join code, idempotent registration/start/submit, private question key, persisted answers, server scoring, pre/post pairing, phase controls, trainer results');
 fs.writeFileSync('/tmp/training-api-e2e-result.json',JSON.stringify({preScore:first.score,checks:17,session}));
})().catch(e=>{console.error(e);process.exitCode=1;});
