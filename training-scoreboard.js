/* Final ranking is calculated and frozen by the server after the claim window. */
window.TrainingScoreboard=(()=>{
 'use strict';
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const num=n=>n==null?'—':Number(n).toLocaleString('id-ID',{maximumFractionDigits:2});
 const duration=ms=>ms==null?'—':`${Math.floor(ms/60000)}:${Math.floor(ms/1000%60).toString().padStart(2,'0')}`;
 let latest=null,ctx=null,trainer=false,offset=0;
 function table(rows){return `<div class="table-scroll"><table><thead><tr><th>Posisi</th><th>Peserta</th><th>Kehadiran</th><th>Pre</th><th>Post</th><th>Game</th><th>Total nilai</th><th>Total waktu</th><th>Perkembangan</th></tr></thead><tbody>${rows.map(p=>`<tr><td>${p.position}</td><td>${esc(p.name)}<small>${esc(p.department)}</small></td><td>${num(p.attendance_points)}</td><td>${num(p.pre_score)}</td><td>${num(p.post_score)}</td><td>${p.game_count?num(p.game_score):'—'}</td><td>${num(p.total_score)}</td><td>${duration(p.total_ms)}</td><td>${p.improvement==null?'—':num(p.improvement)}</td></tr>`).join('')}</tbody></table></div>`;}
 function render(d,c,isTrainer=false){
  latest=d;ctx=c;trainer=isTrainer;if(d.scoreboard?.server_time)offset=Date.parse(d.scoreboard.server_time)-Date.now();
  const id=isTrainer?'finalScoreboardTrainer':'finalScoreboardParticipant';let root=document.getElementById(id);
  if(!root){root=document.createElement('section');root.id=id;root.className='card';document.getElementById(isTrainer?'attendanceTrainer':'attendanceParticipant').after(root);}
  const b=d.scoreboard||{locked:true};
  root.hidden=!d.session.attendance_enabled||(!isTrainer&&(!d.participant||b.locked!==false&&!b.final));if(root.hidden){root.replaceChildren();return;}
  const rows=b.rows||[],checked=(d.attendance?.records||[]).some(r=>r.day_no===2),outOpen=(d.session.days||[]).some(x=>x.day_no===2&&x.checkout_open);
  root.innerHTML=`<p class="eyebrow">SAE ENERGY · SCOREBOARD</p><h2>${b.final?'Hasil Akhir Training':isTrainer?'Scoreboard Akhir':'Papan Peringkat'}</h2>`;
  if(isTrainer){root.innerHTML+=`<button id="calculateScoreboard" ${!b.locked||!outOpen?'disabled':''}>${b.locked?'Hitung Scoreboard':b.final?'Scoreboard selesai':'Menunggu 3 menit'}</button>${!b.locked&&!b.final?'<p id="scoreboardCountdown"></p>':b.locked?'<p class="muted">'+(outOpen?'Setelah dihitung, peserta memiliki 3 menit menekan Lihat Hasil Akhir Scoreboard untuk mencatat absen keluar.':'Buka absen keluar Hari 2 terlebih dahulu. Peringkat belum ditampilkan.')+'</p>':''}`;}
  else if(b.locked){root.innerHTML+='<p>🔒 Dibuka trainer di akhir sesi.</p>';return;}
  else if(!b.final){root.innerHTML+=`<p id="scoreboardCountdown"></p><button id="claimScoreboard" ${!checked||b.claimed?'disabled':''}>${b.claimed?'✓ Absen keluar tercatat':'Lihat Hasil Akhir Scoreboard'}</button>${!checked?'<p>Absen masuk Hari 2 terlebih dahulu.</p>':'<p>Tekan tombol dalam 3 menit untuk mencatat absen keluar.</p>'}`;}
  if(b.final){root.innerHTML+=`<div class="scoreboard-podium" style="display:flex;flex-wrap:wrap;gap:12px;margin:24px 0">${rows.filter(p=>p.position<=3).map(p=>`<div style="flex:1;min-width:160px;padding:24px;background:linear-gradient(135deg,#063c55,#057b9b);border-radius:18px;color:white;text-align:center"><div style="font-size:36px">${['🥇','🥈','🥉'][p.position-1]}</div><strong>${esc(p.name)}</strong><p>${num(p.total_score)} poin · ${duration(p.total_ms)}</p></div>`).join('')}</div>`;}
  if(b.final)root.innerHTML+=table(rows);
  const button=document.getElementById(isTrainer?'calculateScoreboard':'claimScoreboard');if(button)button.onclick=async()=>{if(isTrainer&&!confirm('Mulai penilaian akhir? Peserta akan mencatat absen keluar melalui tombol hasil akhir scoreboard selama 3 menit. Jendela tidak dapat diulang.'))return;button.disabled=true;try{c.onState(await c.api(isTrainer?'scoreboard_open':'scoreboard_claim',isTrainer?{}:{token:c.token}));}catch(e){document.getElementById('notice').textContent=e.message;button.disabled=false;}};
  tick();
 }
 function tick(){const b=latest?.scoreboard,node=document.getElementById('scoreboardCountdown');if(!node||!b?.deadline)return;const left=Math.max(0,Math.ceil((Date.parse(b.deadline)-Date.now()-offset)/1000));node.textContent=left?`${trainer?'Waktu melihat hasil':'Klik sebelum waktu habis'} · ${Math.floor(left/60)}:${String(left%60).padStart(2,'0')}`:'Menghitung hasil akhir…';if(!left){const button=document.getElementById('claimScoreboard');if(button)button.disabled=true;}}
 setInterval(tick,1000);
 return {render};
})();

