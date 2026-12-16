/* Attendance is opt-in and shares the same authenticated participant identity as the tests. */
window.TrainingAttendance=(()=>{
 'use strict';
 const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const query=new URLSearchParams(location.search);
 let current=null,context=null,trainerBound=false;
 const stamp=t=>t?new Date(t).toLocaleString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'short',timeStyle:'short'})+' WIB':'Belum tercatat';
 const date=t=>t?new Date(t+'T00:00:00+07:00').toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'long'}):'Belum ditentukan';
 const rec=(p,n)=>(p?.attendance?.records||[]).find(r=>r.day_no===n);
 const day=(s,n)=>(s.days||[]).find(d=>d.day_no===n)||{day_no:n};
 const stateMessage=t=>{if($('notice'))$('notice').textContent=t;};
 const canCheckIn=(s,d)=>!(d.day_no===1&&(s.days||[]).some(x=>x.day_no===2&&x.self_checkin))&&!s.attendance_closed_at&&!d.closed_at&&(d.checkin_open||d.self_checkin||(d.day_no===1&&s.phase==='post'&&d.checkout_open));
 function canStart(data){if(!data.session.attendance_enabled)return true;const r=rec(data,1);return !!r&&!r.checked_out_at;}
 async function action(button,fn){button.disabled=true;stateMessage('');try{const result=await fn();if(result)context.onState(result);}catch(e){stateMessage(e.message);}finally{button.disabled=false;}}
 function recordsHTML(p,s){return [1,2].map(n=>{const r=rec(p,n);return `<tr><td>Hari ${n}<small>${esc(date(day(s,n).scheduled_date))}</small></td><td>${esc(stamp(r?.checked_in_at))}</td><td>${esc(stamp(r?.checked_out_at))}</td></tr>`;}).join('');}
 function renderParticipant(data,ctx){
  window.TrainingExtra?.mount(data,ctx);
  TrainingScoreboard.render(data,ctx);current=data;context=ctx;TrainingDoorprize.participant(data,ctx);const root=$('attendanceParticipant');if(!root)return;
  const s=data.session,active=(data.attempts||[]).some(a=>a.phase===s.phase&&!a.submitted_at);
  root.hidden=!s.attendance_enabled||active;
  const signup=$('registerForm')?.querySelector('button');
  const openDay=(s.days||[]).find(d=>canCheckIn(s,d));
  if(signup)signup.textContent=s.attendance_enabled&&openDay&&openDay.day_no!==2&&query.get('attendance')!=='out'?`Daftar & Absen Masuk Hari ${openDay.day_no}`:'Daftar & lanjutkan';
  if(root.hidden)return;
  if(!data.participant){root.hidden=true;root.innerHTML='';return;}
  const summary=data.attendance||{},done=s.attendance_closed_at;
  let controls='';
  for(const n of[1,2]){const d=day(s,n),r=rec(data,n);
   if(canCheckIn(s,d)&&!r)controls+=`<button data-att-in="${n}">Absen Masuk Hari ${n}${n===1&&s.phase==='pre'&&!(data.attempts||[]).some(a=>a.phase==='pre'&&a.submitted_at)?' & Mulai Pre-test':''}</button>`;
   if(n!==2&&!done&&d.checkout_open&&!d.closed_at&&r&&!r.checked_out_at)controls+=`<button data-att-out="${n}">${n===2?'Absen Keluar Hari 2 & Selesaikan Kehadiran':'Absen Keluar Hari 1'}</button>`;
  }
  root.innerHTML=`<p class="eyebrow">ABSENSI & KEPESERTAAN</p><div class="toolbar"><h2>Kehadiran training dua hari</h2><span class="badge">${esc(summary.status||'Belum lengkap')}</span></div><div class="table-scroll"><table><thead><tr><th>Hari / Jadwal</th><th>Absen masuk</th><th>Absen keluar</th></tr></thead><tbody>${recordsHTML(data,s)}</tbody></table></div><div class="attendance-actions">${controls}<button class="secondary" id="personalParticipation">Unduh laporan kepesertaan</button></div><p class="muted">${done?'Kegiatan ditutup trainer pada '+esc(stamp(done))+'.':controls?'Pilih tombol absensi.':day(s,2).closed_at?'Absensi hari kedua sudah ditutup trainer.':rec(data,2)&&!rec(data,2).checked_out_at?'Absen keluar Hari 2 tercatat saat Anda menekan Lihat Hasil Akhir Scoreboard dalam waktu 3 menit.':'Menunggu trainer membuka absensi berikutnya.'}${summary.date_mismatch?' Tanggal absensi berbeda dari jadwal dan perlu diverifikasi trainer.':''}</p>`;
  root.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.id==='personalParticipation'){action(b,personalPDF);return;}const n=Number(b.dataset.attIn||b.dataset.attOut);if(!n)return;const kind=b.dataset.attIn?'check_in':'check_out';
   if(kind==='check_out'&&!confirm(n===2?'Catat absen keluar dan selesaikan kehadiran hari kedua?':'Catat absen keluar hari pertama?'))return;
   action(b,()=>context.api(kind,{token:context.token,day_no:n}));};
 }
 function renderTrainer(data,ctx){
  window.TrainingExtra?.mount(data,ctx,true);
  TrainingScoreboard.render(data,ctx,true);current=data;context=ctx;TrainingDoorprize.trainer(data,ctx);const root=$('attendanceTrainer');if(!root)return;
  if(!trainerBound){root.innerHTML=`<p class="eyebrow">PELAKSANAAN TRAINING 2 HARI</p><h2>Kehadiran Training</h2><form id="attendanceSettings"><label><input id="attendanceEnabled" type="checkbox"> Aktifkan absensi dua hari</label><div class="attendance-date-grid"><div><label for="attendanceDate1">Tanggal hari pertama</label><input id="attendanceDate1" type="date"></div><div><label for="attendanceDate2">Tanggal hari kedua</label><input id="attendanceDate2" type="date"></div></div><label><input id="requirePostCheckout" type="checkbox" checked> Post-test wajib selesai sebelum absen keluar hari pertama</label><button type="submit">Simpan pengaturan absensi</button></form><div id="attendanceDayControls" class="attendance-day-grid"></div><div class="toolbar"><div><h2>Rekap kepesertaan</h2><p id="attendanceSummary" class="muted"></p></div><button id="closeTrainingEvent">Tutup Kegiatan Training</button></div><div class="table-scroll"><table><thead><tr><th>Nama / Bagian</th><th>H1 Masuk</th><th>H1 Keluar</th><th>H2 Masuk</th><th>H2 Keluar</th><th>Status</th></tr></thead><tbody id="attendanceRows"></tbody></table></div><p class="muted">Penutupan tidak mengisi absensi yang kosong. Data yang belum lengkap tetap ditampilkan sebagai belum lengkap.</p>`;
   $('attendanceSettings').oninput=()=>{$('attendanceSettings').dataset.edited='1';};
   $('attendanceSettings').onsubmit=e=>{e.preventDefault();action(e.submitter,async()=>{const result=await context.api('attendance_config',{enabled:$('attendanceEnabled').checked,day1_date:$('attendanceDate1').value,day2_date:$('attendanceDate2').value,require_post:$('requirePostCheckout').checked});delete $('attendanceSettings').dataset.edited;stateMessage('Pengaturan absensi tersimpan.');return result;});};
   root.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;
    if(b.dataset.attMode){const n=Number(b.dataset.attDay),mode=b.dataset.attMode,participants=current.participants||[];const missing=participants.filter(p=>rec(p,n)&&!rec(p,n)?.checked_out_at).length;
     const text=mode==='closed'?`Tutup absensi hari ${n}? ${missing} peserta belum absen keluar. Catatan kosong tidak akan diisi otomatis.`:`Buka absen ${mode==='in'?'masuk':'keluar'} hari ${n} (${date(day(current.session,n).scheduled_date)})? Waktu yang dicatat adalah waktu aktual server.`;
     if(!confirm(text))return;action(b,()=>context.api('attendance_window',{day_no:n,mode,confirm_incomplete:mode==='closed'}));}
    if(b.id==='closeTrainingEvent'){const missing=(current.participants||[]).filter(p=>!p.attendance?.complete).length;if(!confirm(`Tutup seluruh kegiatan training? ${missing} peserta memiliki data belum lengkap. Pastikan post-test hari pertama dan absensi kedua hari selesai. Data yang kosong tetap kosong.`))return;action(b,()=>context.api('close_training',{confirm_incomplete:true}));}
   });trainerBound=true;
  }
  const s=data.session,form=$('attendanceSettings');
  form.hidden=true;$('closeTrainingEvent').hidden=true;if(!form.dataset.edited&&!form.contains(document.activeElement)){$('attendanceEnabled').checked=!!s.attendance_enabled;$('attendanceDate1').value=day(s,1).scheduled_date||'';$('attendanceDate2').value=day(s,2).scheduled_date||'';$('requirePostCheckout').checked=s.require_post_for_checkout!==false;}
  $('attendanceDayControls').innerHTML=[2].map(n=>{const d=day(s,n),locked=!!data.scoreboard?.opened_at,disabled=!s.attendance_enabled||!!s.attendance_closed_at||!!d.closed_at||locked;return `<section class="attendance-day"><strong>Hari ${n} · ${esc(date(d.scheduled_date))}</strong><p class="muted">${d.closed_at?'Absensi ditutup':d.checkout_open?'Absen keluar dibuka':d.self_checkin||d.checkin_open?'Absen masuk dibuka':'Belum dibuka'}</p><div class="attendance-actions"><button data-att-day="${n}" data-att-mode="out" ${disabled||d.checkout_open?'disabled':''}>${d.checkout_open?'Absen keluar dibuka':'Buka keluar'}</button></div></section>`;}).join('');
  $('attendanceDayControls').hidden=!s.attendance_enabled;
  const people=data.participants||[],complete=people.filter(p=>p.attendance?.complete).length;
  $('attendanceSummary').textContent=`${complete} dari ${people.length} peserta memiliki empat catatan absensi dan pre/post-test lengkap. Game / door prize bersifat opsional.${s.attendance_closed_at?' Kegiatan ditutup pada '+stamp(s.attendance_closed_at)+'.':''}`;
  $('closeTrainingEvent').hidden=!data.scoreboard?.final||!!s.attendance_closed_at;
  $('closeTrainingEvent').disabled=!s.attendance_enabled||!!s.attendance_closed_at||!data.scoreboard?.final;
  $('attendanceRows').innerHTML=people.length?people.map(p=>`<tr><td>${esc(p.name)}<small>${esc(p.department)}</small></td>${[1,2].map(n=>`<td>${esc(stamp(rec(p,n)?.checked_in_at))}</td><td>${esc(stamp(rec(p,n)?.checked_out_at))}</td>`).join('')}<td>${esc(p.attendance?.status||'Belum lengkap')}</td></tr>`).join(''):'<tr><td colspan="6">Belum ada peserta.</td></tr>';
  if($('attendanceQrOptions'))$('attendanceQrOptions').hidden=!s.attendance_enabled;
 }
 async function afterRegister(data,ctx){
  if(!data.session.attendance_enabled||query.get('attendance')==='out'||(data.session.days||[]).some(d=>d.day_no===2&&d.self_checkin))return data;
  const requested=Number(query.get('day'));
  const d=(data.session.days||[]).find(d=>d.day_no!==2&&canCheckIn(data.session,d)&&(!requested||d.day_no===requested));
  return d?ctx.api('check_in',{token:ctx.token,day_no:d.day_no}):data;
 }
 function qrParameters(url,data){if(data.session.attendance_enabled&&$('attendanceQrDay')){url.searchParams.set('day',$('attendanceQrDay').value);url.searchParams.set('attendance',day(data.session,2).checkout_open?'out':'in');}return url;}
 function save(bytes,name){const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
 const clean=t=>String(t??'').replace(/[\u2013\u2014]/g,'-').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
 async function personalPDF(){
  const data=await context.api('state',{token:context.token});context.onState(data);
  const {PDFDocument,StandardFonts,rgb}=PDFLib,doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),logo=await doc.embedJpg(await(await fetch('assets/sae-energy-logo.jpg')).arrayBuffer());
  let page=doc.addPage([595.28,841.89]);page.drawImage(logo,{x:42,y:770,width:95,height:logo.height/logo.width*95});let y=730;
  function text(t,strong=false){for(const line of clean(t).match(/.{1,90}(?:\s|$)|.{1,90}/g)||['']){if(y<65){page=doc.addPage([595.28,841.89]);y=790;}page.drawText(line.trim(),{x:42,y,size:strong?12:10,font:strong?bold:font,color:rgb(.07,.2,.3)});y-=18;}y-=6;}
  text('LAPORAN KEPESERTAAN TRAINING',true);text(data.session.title);text(data.session.customer+' | Project '+data.session.project_no);text('Nama: '+data.participant.name);text('Bagian: '+data.participant.department);
  for(const n of[1,2]){const r=rec(data,n);text('Hari '+n+' | Jadwal: '+date(day(data.session,n).scheduled_date),true);text('Masuk: '+stamp(r?.checked_in_at));text('Keluar: '+stamp(r?.checked_out_at));}
  for(const phase of['pre','post']){const a=(data.attempts||[]).find(a=>a.phase===phase);text((phase==='pre'?'Pre-test':'Post-test')+': '+(a?.submitted_at&&a.score!=null?a.score:'Belum selesai'));}
  for(const a of data.doorprize_attempts||[])text('Door prize ronde '+a.sequence+' ('+(a.slot==='opening'?'awal':'akhir')+'): '+(a.submitted_at?(a.correct?'Benar':'Salah')+' | '+(a.elapsed_ms/1000).toFixed(3)+' detik (termasuk penalti '+((a.penalty_ms||0)/1000)+' detik)':'Belum dikirim'));
  text('Status: '+(data.attendance?.status||'Belum lengkap'),true);text(data.session.attendance_closed_at?'Kegiatan ditutup: '+stamp(data.session.attendance_closed_at):'Kegiatan belum ditutup trainer.');
  page.drawText(clean('Dicetak '+stamp(new Date().toISOString())),{x:42,y:30,size:8,font});save(await doc.save(),'Kepesertaan_Training_'+data.session.id+'.pdf');
 }
 async function appendReport(doc,data,fonts){
  if(!data.session.attendance_enabled)return;
  const {rgb}=PDFLib,{font,bold}=fonts;let page,y;
  const x=[35,60,225,325,425,525,625],widths=[20,160,95,95,95,95,175];
  function text(t,xx,yy,size=8,strong=false){page.drawText(clean(t),{x:xx,y:yy,size,font:strong?bold:font,color:rgb(.08,.2,.29)});}
  function lines(t,w,size=8){const out=[];let value='';for(const word of clean(t).split(/\s+/)){if(font.widthOfTextAtSize((value+' '+word).trim(),size)>w&&value){out.push(value);value=word;}else value=(value+' '+word).trim();}if(value)out.push(value);return out;}
  function newPage(){page=doc.addPage([841.89,595.28]);text('REKAP ABSENSI & KEPESERTAAN TRAINING',35,555,14,true);text(data.session.title+' | '+data.session.customer,35,536,10);text('Hari 1: '+date(day(data.session,1).scheduled_date)+' | Hari 2: '+date(day(data.session,2).scheduled_date),35,518,9);text(data.session.attendance_closed_at?'Ditutup: '+stamp(data.session.attendance_closed_at):'Kegiatan belum ditutup trainer',35,501,9);y=473;['No.','Nama / Bagian','H1 Masuk','H1 Keluar','H2 Masuk','H2 Keluar','Status'].forEach((v,i)=>text(v,x[i],y,8,true));y-=21;}
  newPage();
  for(const [i,p] of (data.participants||[]).entries()){
   const cells=[String(i+1),p.name+' / '+p.department,...[1,2].flatMap(n=>[stamp(rec(p,n)?.checked_in_at),stamp(rec(p,n)?.checked_out_at)]),p.attendance?.status||'Belum lengkap'];
   const wrapped=cells.map((c,j)=>lines(c,widths[j]));const h=Math.max(...wrapped.map(a=>a.length))*11+14;if(y-h<55)newPage();wrapped.forEach((c,j)=>c.forEach((line,k)=>text(line,x[j],y-k*11)));y-=h;page.drawLine({start:{x:35,y:y+10},end:{x:807,y:y+10},thickness:.3,color:rgb(.8,.85,.88)});
  }
  if(data.doorprize_rounds?.length){
   function roundPage(){page=doc.addPage([841.89,595.28]);text('HASIL GAME & DOOR PRIZE HARI KEDUA',35,555,14,true);text(data.session.title+' | '+data.session.customer,35,533,10);text('Waktu akhir = durasi server + penalti. Pemenang ditetapkan saat ronde ditutup.',35,513,9);y=480;}
   roundPage();
   for(const r of data.doorprize_rounds){
    if(y<130)roundPage();
    const title=(data.doorprize_games||[]).find(g=>g.game_key===r.game_key)?.title||'Pilihan ganda';
    text('Ronde '+r.sequence+' | '+title+' | '+(r.slot==='opening'?'Awal':'Akhir')+(r.is_final?' | Absen akhir':'')+' | '+r.state,35,y,10,true);y-=19;
    const winnerLines=lines('Pemenang: '+(r.winner_name||'Belum ditetapkan / tidak ada penyelesaian benar')+(r.winner_elapsed_ms!=null?' | '+(r.winner_elapsed_ms/1000).toFixed(3)+' detik':''),760,9);
    for(const line of winnerLines){text(line,35,y,9);y-=14;}
    text('Peserta / Bagian',35,y,8,true);text('Hasil',395,y,8,true);text('Waktu akhir',525,y,8,true);text('Penalti',655,y,8,true);y-=18;
    for(const p of (data.participants||[]).filter(p=>rec(p,2))){
     const a=(p.attendance?.doorprize||[]).find(a=>a.round_id===r.id),names=lines(p.name+' / '+p.department,340,8),h=Math.max(1,names.length)*12+9;
     if(y-h<55){roundPage();text('Ronde '+r.sequence+' (lanjutan)',35,y,10,true);y-=22;}
     names.forEach((n,i)=>text(n,35,y-i*12));text(a?.submitted_at?(a.correct?'Selesai / benar':'Salah'):'Belum selesai',395,y);text(a?.elapsed_ms!=null?(a.elapsed_ms/1000).toFixed(3)+' dtk':'-',525,y);text(((a?.penalty_ms||0)/1000)+' dtk',655,y);y-=h;
    }
    y-=20;
   }
  }
  const final=data.scoreboard?.final&&Array.isArray(data.scoreboard.rows)?data.scoreboard.rows:null;
  if(final){
   const cols=[35,82,310,400,460,520,580,655,737];
   function rankPage(){page=doc.addPage([841.89,595.28]);text('SCOREBOARD AKHIR - REKAP INTERNAL TRAINER',35,555,14,true);text(data.session.title+' | '+data.session.customer,35,533,10);text('Peringkat final setelah jendela konfirmasi 3 menit. Nilai yang belum ada tetap kosong.',35,513,9);y=480;['Posisi','Peserta / Bagian','Kehadiran','Pre','Post','Game','Total','Waktu','Delta'].forEach((v,i)=>text(v,cols[i],y,8,true));y-=20;}
   const fmt=v=>v==null?'-':Number(v).toLocaleString('id-ID',{maximumFractionDigits:2});
   const time=ms=>ms==null?'-':Math.floor(ms/60000)+':'+String(Math.floor(ms/1000%60)).padStart(2,'0');
   rankPage();
   for(const r of final){const name=lines(r.name+' / '+r.department,218),h=Math.max(1,name.length)*11+13;if(y-h<55)rankPage();
    text(r.position,cols[0],y);name.forEach((v,i)=>text(v,cols[1],y-i*11));[r.attendance_points,r.pre_score,r.post_score,r.game_count?r.game_score:null,r.total_score].forEach((v,i)=>text(fmt(v),cols[i+2],y));text(time(r.total_ms),cols[7],y);text(fmt(r.improvement),cols[8],y);y-=h;
   }
  }
 }
 return {renderParticipant,renderTrainer,afterRegister,canStart,qrParameters,appendReport};
})();
