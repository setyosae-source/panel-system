/* Layout only: all attendance, round and ranking actions retain their existing handlers. */
window.TrainingTrainerLayout=(()=>{
 'use strict';
 const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const record=(p,n)=>(p.attendance?.records||[]).find(r=>r.day_no===n);
 const stamp=t=>t?new Date(t).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'—';
 const metric=(n,label)=>`<div class="metric"><strong>${n}</strong><span>${label}</span></div>`;
 function move(id,target){const node=$(id),parent=$(target);if(node&&parent&&node.parentElement!==parent)parent.append(node);}
 function render(data){
  if(!$('day2Workspace'))return;
  const people=data.participants||[],day=(data.session.days||[]).find(d=>d.day_no===2),date=day?.scheduled_date;
  $('day2Date').textContent=date?new Date(date+'T00:00:00+07:00').toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'long'})+' · WIB':'Hari Kedua · WIB';
  $('phaseBadge').textContent=data.scoreboard?.final?'Hasil akhir tersedia':data.session.attendance_closed_at?'Training selesai':'Hari 2 · Game & Praktik';
  const checked=people.filter(p=>record(p,2)),finished=checked.filter(p=>record(p,2)?.checked_out_at),played=people.filter(p=>(p.attendance?.doorprize||[]).some(a=>a.submitted_at));
  $('day2Metrics').innerHTML=metric(people.length,'Peserta')+metric(checked.length,'Absen masuk')+metric(played.length,'Sudah ikut game')+metric(finished.length,'Kehadiran akhir');
  move('attendanceTrainer','day2AttendanceMount');move('doorprizeTrainer','day2GamesMount');move('finalScoreboardTrainer','day2ScoreboardMount');move('assessmentLiveMonitor','day1MonitorMount');
  const att=$('attendanceTrainer');
  if(att){
   att.querySelector('.eyebrow').textContent='KEHADIRAN HARI KEDUA';att.querySelector('h2').textContent='Kehadiran Peserta';
   $('attendanceSettings').hidden=true;
   $('attendanceDayControls').hidden=!data.session.attendance_enabled;
   $('closeTrainingEvent').hidden=!data.scoreboard?.final||!!data.session.attendance_closed_at;
   $('attendanceSummary').textContent=`${checked.length} masuk · ${finished.length} selesai`;
   att.querySelector('thead').innerHTML='<tr><th>Nama / Bagian</th><th>Masuk</th><th>Selesai</th><th>Status</th></tr>';
   $('attendanceRows').innerHTML=people.map(p=>{const r=record(p,2);return `<tr><td>${esc(p.name)}<small>${esc(p.department)}</small></td><td>${stamp(r?.checked_in_at)}</td><td>${stamp(r?.checked_out_at)}</td><td>${r?.checked_out_at?'Selesai':r?'Hadir':'Belum masuk'}</td></tr>`;}).join('')||'<tr><td colspan="4">Belum ada peserta.</td></tr>';
   att.querySelector(':scope > p:last-child:not(.eyebrow)')?.setAttribute('hidden','');
  }
  $('day1AttendanceRows').innerHTML=people.map(p=>{const r=record(p,1);return `<tr><td>${esc(p.name)}<small>${esc(p.department)}</small></td><td>${stamp(r?.checked_in_at)}</td><td>${stamp(r?.checked_out_at)}</td></tr>`;}).join('')||'<tr><td colspan="3">Belum ada peserta.</td></tr>';
  const qrHeading=$('day2QrMount')?.querySelector('h2');if(qrHeading)qrHeading.textContent=day?.checkout_open?'Absen Keluar Hari 2':'Absen Masuk Hari 2';
  const game=$('doorprizeTrainer');
  if(game){
   game.querySelector('h2').textContent='Game Hari Kedua';game.querySelector('.eyebrow').textContent='GAME & LIVE RESULT';
   game.querySelectorAll(':scope > p:not(.eyebrow)').forEach(p=>p.hidden=true);game.querySelector('hr')?.setAttribute('hidden','');
   if(!$('gamePreparation')){const details=document.createElement('details');details.id='gamePreparation';details.className='trainer-disclosure';const summary=document.createElement('summary');summary.textContent='Tambah game / soal';details.append(summary,$('doorPrepare'));$('doorBoard').before(details);}
   $('doorClose').textContent='Tutup Ronde';$('doorMonitor').textContent='Monitor Game';
  }
  const monitor=$('assessmentLiveMonitor');if(monitor&&!monitor.dataset.historyBound){monitor.dataset.historyBound='1';monitor.querySelector('[data-live-control]')?.addEventListener('click',()=>{$('day1History').open=true;$('assessmentSettings').open=true;},true);if(['pre','post'].includes(new URLSearchParams(location.search).get('monitor')))$('day1History').open=true;}
 }
 return {render};
})();
