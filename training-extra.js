/* Independent extra test: no writes to attendance, original assessments, games or final ranking. */
window.TrainingExtra=(()=>{
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const endpoint='https://sswslwddemackxrrbpre.supabase.co/functions/v1/training-closing-api';
 let context=null,session='',isTrainer=false,root=null,busy=false,pending=false,last=0,clockOffset=0,data=null,answers={},dirty=false,saving=null,saveTimer=null,examKey='',submitting=false;
 const duration=ms=>ms==null?'—':`${Math.floor(ms/60000).toString().padStart(2,'0')}:${Math.floor(ms/1000%60).toString().padStart(2,'0')}`;
 const key=()=>`sae_extra_${session}_${context?.token||''}`;
 function styles(){if(document.getElementById('trainingExtraStyle'))return;const s=document.createElement('style');s.id='trainingExtraStyle';s.textContent=`.training-extra{border-top:4px solid #0796ae}.training-extra .extra-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center}.training-extra .extra-note{color:#617989;font-size:13px}.training-extra .extra-error{color:#b83232;min-height:1.5em}.training-extra .extra-timer{font-size:28px;font-weight:800;color:#086a8b}.training-extra .extra-metrics{display:flex;gap:18px;flex-wrap:wrap;margin:20px 0}.training-extra .extra-metrics b{font-size:25px;display:block}.training-extra .extra-metrics span{color:#557080;font-size:13px}.training-extra .extra-question{margin:20px 0;padding:18px;border:1px solid #cddfe8;border-radius:12px}.training-extra .extra-question legend{font-weight:700;padding:0 6px}.training-extra .extra-option{display:flex;align-items:flex-start;gap:10px;padding:12px;border:2px solid #dbe6ec;border-radius:8px;margin:9px 0;cursor:pointer;font-weight:400}.training-extra .extra-option.selected{background:#def5fc;border-color:#0785a8;color:#064b68}.training-extra .extra-option input{width:auto;margin-top:5px;flex:none}.training-extra table{width:100%;white-space:nowrap}.training-extra td small{display:block}.training-extra .extra-count{font-weight:bold;color:#087c62}.training-extra.extra-expanded{position:fixed;inset:0;z-index:11000;overflow:auto;margin:0;border-radius:0;background:#f5f9fb}.training-extra .extra-actions{display:flex;gap:10px;flex-wrap:wrap;margin-top:18px}.training-extra .extra-result{font-size:38px;font-weight:800;color:#087b60}@media(max-width:600px){.training-extra{padding:18px}.training-extra .extra-question{padding:12px}}`;document.head.append(s);}
 async function api(action,body={}){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{const auth=isTrainer?(sessionStorage.getItem('sae_training_trainer')||localStorage.getItem('sae_secure_session_v1')||''):'';
   const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(auth?{'x-panel-session':auth}:{})},body:JSON.stringify({session,action,...(!isTrainer?{token:context.token}:{}),...body}),signal:controller.signal});const d=await r.json();if(!r.ok)throw Error(d.error||'Permintaan gagal');return d;
  }catch(e){if(e.name==='AbortError')throw Error('Koneksi tes tambahan terputus. Jawaban lokal tetap tersimpan.');throw e;}finally{clearTimeout(timer)}
 }
 function message(s){const n=root?.querySelector('.extra-error');if(n)n.textContent=s;}
 async function action(button,fn){if(button)button.disabled=true;message('');try{await fn()}catch(e){message(e.message)}finally{if(button?.isConnected)button.disabled=false}}
 function mount(d,c,trainer=false){
  const allowed=trainer||!!d.participant;
  if(!allowed){if(root){root.hidden=true;root.replaceChildren()}context=null;data=null;examKey='';dirty=false;return;}
  context=c;session=d.session.id;isTrainer=trainer;styles();
  const id=trainer?'extraTrainer':'extraParticipant';let next=document.getElementById(id);
  if(!next){next=document.createElement('section');next.id=id;next.className='card training-extra';if(trainer&&document.getElementById('day2ScoreboardMount'))document.getElementById('day2ScoreboardMount').after(next);else document.getElementById(trainer?'attendanceTrainer':'attendanceParticipant')?.after(next);}
  root=next;if(Date.now()-last>2500)refresh();
 }
 async function refresh(){if(!context||busy||pending||!root?.isConnected||root.closest('[hidden]'))return;busy=true;try{const d=await api(isTrainer?'trainer':'state');last=Date.now();if(!context)return;render(d)}catch(e){if(root&&!root.hidden)message(e.message)}finally{busy=false}}
 function header(d){return `<p class="eyebrow">TES TAMBAHAN</p><h2>${esc(d.test.title)}</h2><p class="extra-note">5 soal · 5 menit · Terpisah dari penilaian training dua hari</p><p class="extra-error" role="status"></p>`;}
 function render(d){
  data=d;if(d.server_time)clockOffset=Date.parse(d.server_time)-Date.now();root.hidden=!d.available;if(root.hidden)return;
  if(isTrainer){renderTrainer(d);return;}
  const a=d.attempt;
  if(a&&!a.submitted_at){
   const next=d.test.id+':'+a.started_at;
   if(examKey!==next||!root.querySelector('.extra-form')){
    examKey=next;answers={...(a.answers||{})};dirty=false;
    try{const local=JSON.parse(localStorage.getItem(key())||'null');if(local?.started_at===a.started_at){answers={...answers,...local.answers};dirty=JSON.stringify(answers)!==JSON.stringify(a.answers||{})}}catch{}
    root.innerHTML=header(d)+`<div class="extra-tools"><strong class="extra-timer"></strong><span class="extra-count"></span></div><form class="extra-form">${d.questions.map(q=>`<fieldset class="extra-question"><legend>${q.id}. ${esc(q.question)}</legend>${q.options.map((s,i)=>`<label class="extra-option ${answers[q.id]===i?'selected':''}"><input type="radio" name="extra${q.id}" data-q="${q.id}" value="${i}" ${answers[q.id]===i?'checked':''}><span>${String.fromCharCode(65+i)}. ${esc(s)}</span></label>`).join('')}</fieldset>`).join('')}<p class="extra-save" role="status"></p><button type="submit">Kirim tes tambahan</button></form>`;
    root.querySelector('.extra-form').onchange=e=>{const q=e.target.dataset.q;if(!q)return;answers[q]=Number(e.target.value);dirty=true;localStorage.setItem(key(),JSON.stringify({started_at:a.started_at,answers}));for(const label of e.target.closest('fieldset').querySelectorAll('label'))label.classList.toggle('selected',label.querySelector('input').checked);counts();clearTimeout(saveTimer);saveTimer=setTimeout(()=>save().catch(e=>message(e.message)),250)};
    root.querySelector('.extra-form').onsubmit=e=>{e.preventDefault();if(Object.keys(answers).length<5&&!confirm('Masih ada soal belum dijawab. Kirim jawaban sekarang?'))return;submit()};
    if(dirty)save().catch(e=>message(e.message));
   }
   counts();tick();return;
  }
  examKey='';dirty=false;clearTimeout(saveTimer);
  if(a?.submitted_at){localStorage.removeItem(key());root.innerHTML=header(d)+`<p>Tes tambahan selesai</p><div class="extra-result">${Number(a.score).toLocaleString('id-ID')} / 100</div><p>Waktu ${duration(Date.parse(a.submitted_at)-Date.parse(a.started_at))}${a.auto_submitted?' · Waktu habis':''}</p>`;return;}
  root.innerHTML=header(d)+(d.test.status==='open'?'<button class="extra-start">Mulai Tes Tambahan</button>':`<p>${d.test.status==='draft'?'Menunggu trainer membuka tes tambahan.':'Penerimaan tes tambahan sudah ditutup.'}</p>`);
  root.querySelector('.extra-start')?.addEventListener('click',e=>action(e.currentTarget,async()=>{pending=true;try{render(await api('start'));root.scrollIntoView({behavior:'smooth',block:'start'})}finally{pending=false}}));
 }
 function counts(){const n=root?.querySelector('.extra-count');if(n)n.textContent=`${Object.keys(answers).length} / 5 terjawab`;}
 async function save(){
  if(saving){await saving;if(dirty)return save();return;}
  if(!dirty||!examKey||data?.attempt?.submitted_at)return;
  const snapshot=JSON.stringify(answers);saving=(async()=>{const d=await api('save',{answers:JSON.parse(snapshot)});if(JSON.stringify(answers)===snapshot)dirty=false;const n=root.querySelector('.extra-save');if(n)n.textContent=dirty?'Menyimpan…':'Jawaban tersimpan';if(d.attempt?.submitted_at)render(d)})();
  try{await saving}finally{saving=null}
 }
 async function submit(){if(submitting||!examKey)return;submitting=true;pending=true;const b=root.querySelector('button[type="submit"]');if(b)b.disabled=true;message('');try{await save();if(examKey)render(await api('submit',{answers:{...answers}}))}catch(e){message(e.message);if(b?.isConnected)b.disabled=false}finally{submitting=false;pending=false}}
 function tick(){if(!context||root?.closest('[hidden]')||!data?.attempt||data.attempt.submitted_at||!root||isTrainer)return;const left=Math.max(0,Math.ceil((Date.parse(data.attempt.deadline)-Date.now()-clockOffset)/1000)),n=root.querySelector('.extra-timer');if(n)n.textContent=duration(left*1000);if(left===0&&!submitting)submit()}
 function renderTrainer(d){
  const rows=d.participants||[],done=rows.filter(p=>p.submitted_at).length,active=rows.filter(p=>p.started_at&&!p.submitted_at).length;
  const expanded=root.classList.contains('extra-expanded'),oldActions=root.querySelector('.extra-actions'),oldDetails=root.querySelector('details'),sameStatus=root.dataset.extraStatus===d.test.status;root.dataset.extraStatus=d.test.status;
  root.innerHTML=header(d)+`<div class="extra-actions">${d.test.status==='draft'?'<button data-extra="open">Buka Tes Tambahan</button>':d.test.status==='open'?'<button data-extra="close" class="secondary">Tutup peserta baru</button>':'<span class="badge">Penerimaan ditutup</span>'}<button data-extra="refresh" class="secondary">Perbarui</button><button data-extra="monitor" class="secondary">${expanded?'Kecilkan monitor':'Perbesar monitor'}</button></div><div class="extra-metrics"><div><b>${rows.length}</b><span>Terdaftar</span></div><div><b>${rows.length-done-active}</b><span>Belum mulai</span></div><div><b>${active}</b><span>Mengerjakan</span></div><div><b>${done}</b><span>Selesai</span></div></div><div class="table-scroll"><table><thead><tr><th>Peserta</th><th>Status</th><th>Jawaban</th><th>Nilai</th><th>Waktu / Sisa</th>${[1,2,3,4,5].map(i=>`<th>S${i}</th>`).join('')}</tr></thead><tbody>${rows.map(p=>`<tr><td>${esc(p.name)}<small>${esc(p.department)}</small></td><td>${p.submitted_at?'Selesai':p.started_at?'Mengerjakan':'Belum mulai'}</td><td>${p.started_at?p.answered+' / 5':'—'}</td><td>${p.score==null?'—':Number(p.score).toLocaleString('id-ID')}</td><td>${p.submitted_at?duration(p.elapsed_ms):p.started_at?duration(Math.max(0,Date.parse(p.deadline)-Date.now()-clockOffset)):'—'}</td>${[1,2,3,4,5].map(i=>{const q=p.per_question?.find(q=>q.id===i);return `<td>${q?q.correct?'✅':q.answered?'❌':'—':'—'}</td>`}).join('')}</tr>`).join('')}</tbody></table></div><p class="extra-note">LIVE · ${new Date(d.server_time).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta'})} WIB</p><details><summary>Soal dan kunci jawaban</summary>${(d.questions||[]).map(q=>`<p><b>${q.id}. ${esc(q.question)}</b><br>${esc(q.options[q.correct_index])}</p>`).join('')}</details>`;
  if(sameStatus&&oldActions)root.querySelector('.extra-actions').replaceWith(oldActions);if(oldDetails)root.querySelector('details').replaceWith(oldDetails);
  for(const b of root.querySelectorAll('[data-extra]'))b.onclick=()=>{const type=b.dataset.extra;if(type==='monitor'){root.classList.toggle('extra-expanded');b.textContent=root.classList.contains('extra-expanded')?'Kecilkan monitor':'Perbesar monitor';return;}if(type==='refresh'){last=0;refresh();return;}if(type==='close'&&!confirm('Tutup penerimaan peserta baru? Peserta yang sedang mengerjakan tetap dapat menyelesaikan tes.'))return;action(b,async()=>{pending=true;try{render(await api(type))}finally{pending=false}})};
 }
 setInterval(()=>{if(context&&root?.isConnected)refresh()},3000);setInterval(tick,1000);
 return {mount};
})();
