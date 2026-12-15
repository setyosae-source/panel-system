/* Trainer-only assessment monitor; uses the existing authenticated trainer response. */
(function(global){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function derive(data,phase='pre',now=Date.now()){
  const total=Number(data.question_count)||0;
  const rows=(data.participants||[]).map(p=>{const a=(p.attempts||[]).find(a=>a.phase===phase);const answered=a?Object.values(a.answers||{}).filter(v=>Number.isInteger(v)&&v>=0&&v<=3).length:0;const remaining=a&&!a.submitted_at?Math.max(0,Math.ceil((Date.parse(a.deadline)-now)/1000)):null;
   return {id:p.id,name:p.name,department:p.department,answered:Math.min(answered,total),total,remaining,status:!a?'waiting':a.submitted_at?'done':remaining===0?'expired':'active',score:a?.submitted_at&&a.score!=null?Number(a.score):null,submitted:a?.submitted_at||null};
  });
  const done=rows.filter(r=>r.status==='done'),scores=done.map(r=>r.score).filter(Number.isFinite);
  return {rows,total,registered:rows.length,waiting:rows.filter(r=>r.status==='waiting').length,active:rows.filter(r=>r.status==='active').length,expired:rows.filter(r=>r.status==='expired').length,done:done.length,average:scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:null};
 }
 let data,context,root,phase='pre',offset=0,synced=0,focused=false;
 const fmt=n=>n==null?'—':Number(n).toLocaleString('id-ID',{maximumFractionDigits:2});
 const label={waiting:'Belum mulai',active:'Mengerjakan',expired:'Waktu habis',done:'Selesai'};
 const clock=n=>n==null?'—':Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toString().padStart(2,'0');
 function focus(value){focused=value;document.body.classList.toggle('assessment-monitor-mode',value);if(root)root.querySelector('[data-live-focus]').textContent=value?'Kembali dashboard':'Buka layar monitor';}
 function render(d,ctx){
  if(!global.document||document.body.dataset.trainingRole!=='trainer')return;
  data=d;context=ctx;synced=Date.now();offset=d.server_time?Date.parse(d.server_time)-synced:0;
  if(!root){root=document.createElement('section');root.id='assessmentLiveMonitor';root.className='card';document.getElementById('metrics').before(root);
   const requested=new URLSearchParams(location.search).get('monitor');if(requested==='pre'||requested==='post'){phase=requested;focused=true;}
   root.innerHTML='<div class="live-heading"><div><p class="eyebrow">SAE ENERGY · LIVE CONTROL</p><h2>Monitor <span data-live-title>Pre-test</span></h2><p data-live-session></p></div><div class="live-actions"><select aria-label="Jenis test" data-live-phase><option value="pre">Pre-test</option><option value="post">Post-test</option></select><button type="button" data-live-focus></button><button type="button" class="secondary" data-live-refresh>Perbarui</button><button type="button" class="secondary" data-live-control>Kontrol tahap</button></div></div><div class="live-sync" role="status"></div><div class="live-metrics"></div><div class="table-scroll"><table class="live-test-table"><thead><tr><th>No.</th><th>Peserta / Bagian</th><th>Status</th><th>Jawaban tersimpan</th><th>Sisa waktu</th><th>Nilai</th></tr></thead><tbody></tbody></table></div>';
   root.querySelector('[data-live-phase]').value=phase;
   root.querySelector('[data-live-phase]').onchange=e=>{phase=e.target.value;paint();};
   root.querySelector('[data-live-focus]').onclick=()=>focus(!focused);
   root.querySelector('[data-live-refresh]').onclick=()=>context.refresh();
   root.querySelector('[data-live-control]').onclick=()=>{focus(false);document.getElementById('phaseForm').scrollIntoView({behavior:'smooth',block:'center'});};
   focus(focused);
  }
  paint();
 }
 function paint(){
  if(!root||!data)return;const v=derive(data,phase,Date.now()+offset),stale=Date.now()-synced>15000;
  root.querySelector('[data-live-title]').textContent=phase==='pre'?'Pre-test':'Post-test';
  root.querySelector('[data-live-session]').textContent=data.session.title+' · '+data.session.customer;
  root.querySelector('.live-sync').textContent=(stale?'Koneksi tertunda · ':'● LIVE · ')+new Date(synced+offset).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB';root.querySelector('.live-sync').classList.toggle('stale',stale);
  root.querySelector('.live-metrics').innerHTML=[[v.registered,'Peserta'],[v.waiting,'Belum mulai'],[v.active,'Mengerjakan'],[v.done,'Selesai'],[v.expired,'Waktu habis'],[fmt(v.average),'Rata-rata selesai']].map(([n,t])=>'<div><strong>'+esc(n)+'</strong><span>'+t+'</span></div>').join('');
  root.querySelector('tbody').innerHTML=v.rows.length?v.rows.map((r,i)=>'<tr><td>'+(i+1)+'</td><td><strong>'+esc(r.name)+'</strong><small>'+esc(r.department)+'</small></td><td><span class="live-status '+r.status+'">'+label[r.status]+'</span></td><td><div class="live-answer"><progress max="'+(r.total||1)+'" value="'+r.answered+'"></progress><span>'+r.answered+' / '+r.total+'</span></div></td><td class="live-time '+(r.remaining!=null&&r.remaining<=60?'urgent':'')+'">'+(r.status==='done'?'Selesai':clock(r.remaining))+'</td><td class="live-score">'+esc(fmt(r.score))+'</td></tr>').join(''):'<tr><td colspan="6">Belum ada peserta.</td></tr>';
 }
 if(global.document){setInterval(paint,1000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)paint();});}
 const api={render,derive};global.TrainingLiveMonitor=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
