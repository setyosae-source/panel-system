/* SAE training is independent of operational panel scripts and their storage keys. */
(() => {
  'use strict';
  const ENDPOINT='https://sswslwddemackxrrbpre.supabase.co/functions/v1/training-api';
  const params=new URLSearchParams(location.search), session=params.get('session')||'skpi-i7267', trainer=document.body.dataset.trainingRole==='trainer';
  // Keep previously shared trainer URLs working while each page has a fixed role.
  if(!trainer&&params.get('trainer')==='1'){const target=new URL('training-trainer.html',location.href);target.search=location.search;target.searchParams.delete('trainer');location.replace(target.href);return;}
  const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const key=`sae_training_${session}`, trainerKey='sae_training_trainer';
  let token=trainer?'':localStorage.getItem(key)||'', trainerToken=trainer?(sessionStorage.getItem(trainerKey)||localStorage.getItem('sae_secure_session_v1')||''):'';
  let state=null, answers={}, examPhase='', examKey='', deadline=0, offset=0, dirty=false, saveTimer, polling=false, saving=null, submitting=false, dashboardReady=false, lastSync=0;
  const phaseLabel={closed:'Menunggu / Materi training',pre:'Pre-test dibuka',post:'Post-test dibuka',finished:'Training selesai'};
  function notice(message=''){$('notice').textContent=message;}
  function show(id,visible){const node=$(id);if(node)node.hidden=!visible;}
  async function api(action,data={}){
    const controller=new AbortController(), timeout=setTimeout(()=>controller.abort(),18000);
    try{
      const r=await fetch(ENDPOINT,{method:'POST',headers:{'Content-Type':'application/json',...(trainerToken?{'x-panel-session':trainerToken}:{})},body:JSON.stringify({session,action,...data}),signal:controller.signal});
      const result=await r.json();
      if(!r.ok)throw new Error(result.error||'Permintaan gagal');
      $('connection').textContent=''; lastSync=Date.now();
      if(result.server_time)offset=Date.parse(result.server_time)-Date.now();
      return result;
    }catch(e){if(e.name==='AbortError')throw new Error('Koneksi melewati batas waktu. Coba lagi; jawaban lokal tetap disimpan.');throw e;}
    finally{clearTimeout(timeout);}
  }
  async function run(button,fn){button.disabled=true;notice();try{await fn();}catch(e){notice(e.message);}finally{button.disabled=false;}}
  function heading(s){$('title').textContent=s.title;$('customer').textContent=`${s.customer} · Project ${s.project_no}`;$('phaseBadge').textContent=s.attendance_enabled&&!s.attendance_closed_at&&s.phase==='finished'?'Assessment hari 1 selesai':phaseLabel[s.phase]||s.phase;}
  function metric(value,label,positive=false){return `<div class="metric${positive?' positive':''}"><strong>${esc(value)}</strong><span>${esc(label)}</span></div>`;}
  const score=a=>a?.submitted_at&&a.score!=null?Number(a.score):null;
  const format=n=>n==null?'—':Number(n).toLocaleString('id-ID',{maximumFractionDigits:2});
  const attempt=(p,phase)=>(p.attempts||[]).find(a=>a.phase===phase);
  const avg=items=>items.length?items.reduce((a,b)=>a+b,0)/items.length:null;
  // Use persisted server timestamps, never the browser countdown or test deadline.
  function completionSeconds(a){
    if(!a?.started_at||!a?.submitted_at)return null;
    const start=Date.parse(a.started_at),end=Date.parse(a.submitted_at);
    return Number.isFinite(start)&&Number.isFinite(end)&&end>=start?Math.round((end-start)/1000):null;
  }
  function durationText(seconds){
    if(seconds==null)return '—';
    return `${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toString().padStart(2,'0')}`;
  }
  function durationComparison(pre,post){
    if(pre==null||post==null)return '—';
    const difference=post-pre;
    return difference===0?'Sama':`${durationText(Math.abs(difference))} ${difference<0?'lebih cepat':'lebih lama'}`;
  }
  function draftKey(phase){return `${key}_${token}_${phase}`;}
  function readDraft(phase){try{return JSON.parse(localStorage.getItem(draftKey(phase))||'null');}catch{return null;}}
  function persistDraft(){localStorage.setItem(draftKey(examPhase),JSON.stringify({answers,updated:Date.now()}));}
  function renderParticipant(data){
    state=data;heading(data.session);
    TrainingAttendance.renderParticipant(data,{api,token,onState:renderParticipant});
    show('registration',!data.participant);show('participantHome',!!data.participant);
    if(!data.participant){show('exam',false);return;}
    $('participantName').textContent=data.participant.name;$('participantDepartment').textContent=data.participant.department;
    const pre=score(attempt(data,'pre')),post=score(attempt(data,'post'));
    $('ownResults').innerHTML=metric(format(pre),'Nilai pre-test')+metric(format(post),'Nilai post-test')+metric(pre!=null&&post!=null?`${post-pre>=0?'+':''}${format(post-pre)}`:'—','Peningkatan (poin)',true);
    const preDuration=completionSeconds(attempt(data,'pre')),postDuration=completionSeconds(attempt(data,'post'));
    $('ownResults').innerHTML+=metric(durationText(preDuration),'Durasi pre-test (menit:detik)')+metric(durationText(postDuration),'Durasi post-test (menit:detik)')+metric(durationComparison(preDuration,postDuration),'Perbandingan durasi');
    const phase=data.session.phase,a=attempt(data,phase),active=a&&!a.submitted_at;
    show('exam',!!active);show('participantHome',!active);
    if(active){
      deadline=Date.parse(a.deadline);
      const nextKey=`${phase}:${a.started_at}`;
      if(examKey!==nextKey){
        examKey=nextKey;examPhase=phase;
        const draft=readDraft(phase);answers=draft?.answers||a.answers||{};dirty=!!draft;
        $('examTitle').textContent=phase==='pre'?'Pre-test':'Post-test';
        $('questions').innerHTML=data.questions.map((q,i)=>`<fieldset class="question"><legend><span class="topic">${esc(q.topic)}</span>${i+1}. ${esc(q.question)}</legend>${q.options.map((option,n)=>`<label class="option"><input type="radio" name="q${q.id}" value="${n}" data-question="${q.id}" ${answers[q.id]===n?'checked':''}><span>${String.fromCharCode(65+n)}. ${esc(option)}</span></label>`).join('')}</fieldset>`).join('');
        updateCount();if(dirty)scheduleSave();
      }
      $('submitTest').textContent=data.session.attendance_enabled&&phase==='post'?'Kirim Post-test & Absen Keluar Hari 1':'Kirim jawaban';tick();return;
    }
    if(examKey){localStorage.removeItem(draftKey(examPhase));examKey='';dirty=false;}
    let title='',text='',start=false;
    if(phase==='closed'){title=pre==null?'Menunggu pre-test':'Waktu materi training';text=pre==null?'Identitas Anda sudah terdaftar. Test dapat dimulai setelah trainer membukanya.':'Pre-test Anda sudah tersimpan. Ikuti materi training, lalu tunggu trainer membuka post-test.';}
    if(phase==='pre'){title=pre==null?'Siap mengikuti pre-test?':'Pre-test selesai';text=pre==null?`${data.session.duration_minutes} menit · ${data.question_count} soal pilihan ganda. Timer dimulai setelah Anda menekan tombol di bawah.`:'Nilai Anda sudah tersimpan. Silakan mengikuti materi training.';start=pre==null;}
    if(phase==='post'){title=post!=null?'Post-test selesai':'Siap mengikuti post-test?';text=post!=null?'Terima kasih. Hasil assessment Anda telah masuk ke laporan trainer.':`${data.session.duration_minutes} menit · ${data.question_count} soal pilihan ganda.`;start=post==null;}
    if(phase==='finished'){title='Training telah selesai';text='Terima kasih telah mengikuti training. Hasil yang sudah dikirim tersimpan dalam laporan pelaksanaan.';}
    if(data.session.attendance_enabled&&!data.session.attendance_closed_at&&post!=null){title='Assessment hari pertama selesai';text='Hasil pre-test dan post-test tersimpan. Ikuti absensi hari kedua. Game / door prize dapat disisipkan oleh trainer.';start=false;}
    $('introTitle').textContent=title;$('introText').textContent=text;if(start&&!TrainingAttendance.canStart(data)){text='Lakukan absen masuk terlebih dahulu melalui tombol absensi di atas.';start=false;}$('introText').textContent=text;show('startTest',start);
  }
  function updateCount(){const total=state?.question_count??state?.questions?.length??0;$('answerCount').textContent=`${Object.keys(answers).length} dari ${total} soal terjawab`;}
  function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>save().catch(e=>{$('saveStatus').textContent='Belum tersinkron. Mencoba kembali…';$('connection').textContent=e.message;}),600);}
  async function save(){
    if(saving){await saving;if(dirty)return save();return;}
    if(!dirty||!examKey||submitting)return;
    const snapshot=JSON.stringify(answers),phase=examPhase;
    saving=(async()=>{const result=await api('save',{token,phase,answers:JSON.parse(snapshot)});if(JSON.stringify(answers)===snapshot)dirty=false;$('saveStatus').textContent=dirty?'Menyimpan jawaban…':'Tersimpan di server';if(result.attempts.find(a=>a.phase===phase)?.submitted_at)renderParticipant(result);})();
    try{await saving;}finally{saving=null;}
  }
  function tick(){
    if(!examKey)return;
    const left=Math.max(0,Math.ceil((deadline-Date.now()-offset)/1000));
    $('timer').textContent=`${Math.floor(left/60).toString().padStart(2,'0')}:${(left%60).toString().padStart(2,'0')}`;
    $('timer').classList.toggle('urgent',left<=60);
    if(left===0&&!submitting){finish(true).catch(e=>{$('connection').textContent=e.message;});}
  }
  async function finish(automatic=false){
    if(submitting||!examKey)return;
    if(!automatic){const missing=(state.question_count??state.questions?.length??0)-Object.keys(answers).length;if(!confirm(missing?`Masih ada ${missing} soal belum dijawab. Kirim dan akhiri test?`:'Kirim jawaban dan akhiri test? Jawaban tidak dapat diubah setelah dikirim.'))return;}
    submitting=true;$('submitTest').disabled=true;clearTimeout(saveTimer);
    try{if(saving)await saving;const result=await api('submit',{token,phase:examPhase,answers:{...answers}});dirty=false;renderParticipant(result);notice(automatic?'Waktu habis. Nilai dihitung dari jawaban yang tersimpan sebelum batas waktu.':'Jawaban berhasil dikirim. Hasil Anda sudah tersimpan.');window.scrollTo({top:0,behavior:'smooth'});}
    finally{submitting=false;$('submitTest').disabled=false;}
  }
  let joinUrl='',qrSvg='';
  function renderTrainer(data){
    state=data;heading(data.session);show('trainerLogin',false);show('dashboard',true);
    window.TrainingLiveMonitor?.render(data,{refresh});
    const people=data.participants, pres=people.map(p=>score(attempt(p,'pre'))).filter(n=>n!=null),posts=people.map(p=>score(attempt(p,'post'))).filter(n=>n!=null),paired=people.filter(p=>score(attempt(p,'pre'))!=null&&score(attempt(p,'post'))!=null);
    $('metrics').innerHTML=metric(people.length,'Peserta terdaftar')+metric(format(avg(pres)),`Rata-rata pre-test · ${pres.length} selesai`)+metric(format(avg(posts)),`Rata-rata post-test · ${posts.length} selesai`)+metric(format(avg(paired.map(p=>score(attempt(p,'post'))-score(attempt(p,'pre'))))),'Rata-rata peningkatan (poin)',true);
    if(!dashboardReady||document.activeElement!==$('phase')&&document.activeElement!==$('duration')&&!$('phaseForm').dataset.edited){$('phase').value=data.session.phase;$('duration').value=data.session.duration_minutes;}
    dashboardReady=true;
    $('phaseForm').querySelector('button[type="submit"]').textContent=data.session.phase==='finished'?'Buka ulang tahap test':'Terapkan tahap & durasi';
    $('resultRows').innerHTML=people.length?people.map((p,i)=>{const a=attempt(p,'pre'),b=attempt(p,'post'),pre=score(a),post=score(b);const cell=t=>score(t)!=null?`<span class="score">${format(score(t))}</span>`:t?'Sedang mengerjakan':'Belum mengikuti';return `<tr><td>${i+1}</td><td>${esc(p.name)}</td><td>${esc(p.department)}</td><td>${cell(a)}</td><td>${cell(b)}</td><td class="positive">${pre!=null&&post!=null?`${post-pre>=0?'+':''}${format(post-pre)} poin`:'—'}</td></tr>`;}).join(''):'<tr><td colspan="6" class="muted">Belum ada peserta. Bagikan QR atau tautan bergabung.</td></tr>';
    $('updated').textContent=`Diperbarui ${new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta'})} WIB`;
    const url=new URL('training.html',location.href);url.searchParams.set('session',session);url.searchParams.set('code',data.join_code);TrainingAttendance.qrParameters(url,data);joinUrl=url.href;
    $('displayCode').textContent=data.join_code;$('joinLink').href=joinUrl;$('joinLink').textContent=joinUrl;
    const qr=qrcode(0,'M');qr.addData(joinUrl);qr.make();qrSvg=qr.createSvgTag({cellSize:5,margin:4,scalable:true});$('qr').innerHTML=qrSvg;
    TrainingAttendance.renderTrainer(data,{api,onState:renderTrainer});
    window.TrainingTrainerLayout?.render(data);
  }
  async function refresh(){
    if(polling||submitting)return;polling=true;
    try{
      if(trainer){if(!trainerToken){const data=await api('public');heading(data.session);return;}renderTrainer(await api('trainer'));}
      else if(token){if(dirty)await save();renderParticipant(await api('state',{token}));}
      else{const data=await api('public');state=data;heading(data.session);TrainingAttendance.renderParticipant(data,{api,token,onState:renderParticipant});show('registration',true);}
    }catch(e){$('connection').textContent=e.message;if(!trainer&&/Identitas peserta tidak ditemukan/.test(e.message)){const data=await api('public');state=data;heading(data.session);TrainingAttendance.renderParticipant(data,{api,token,onState:renderParticipant});show('registration',true);$('connection').textContent='Lengkapi pendaftaran peserta untuk melanjutkan.';}if(trainer&&/berakhir|login|akses ditolak/i.test(e.message)){trainerToken='';sessionStorage.removeItem(trainerKey);show('trainerLogin',true);show('dashboard',false);}}
    finally{polling=false;}
  }
  function download(bytes,name,type){const url=URL.createObjectURL(new Blob([bytes],{type})),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
  async function report(){
    const data=await api('trainer');renderTrainer(data);
    const {PDFDocument,StandardFonts,rgb}=PDFLib,doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold),logo=await doc.embedJpg(await(await fetch('assets/sae-energy-logo.jpg')).arrayBuffer());
    doc.setTitle(`Laporan Training ${data.session.title} - ${data.session.customer}`);doc.setAuthor('PT Sarana Andalan Elektrika');
    const ink=rgb(.07,.18,.26),blue=rgb(.03,.25,.39),grey=rgb(.4,.46,.5);let page,y;
    const clean=t=>String(t??'').replace(/[\u2013\u2014]/g,'-').replace(/[^\x20-\x7e\xa0-\xff]/g,'?');
    function text(t,x,yy,size=10,isBold=false,color=ink){page.drawText(clean(t),{x,y:yy,size,font:isBold?bold:font,color});}
    function wrap(t,maxWidth,size=10){const words=clean(t).split(/\s+/),lines=[];let line='';for(const word of words){if(font.widthOfTextAtSize(`${line} ${word}`.trim(),size)>maxWidth&&line){lines.push(line);line=word;}else line=`${line} ${word}`.trim();}if(line)lines.push(line);return lines.length?lines:[''];}
    function newPage(){page=doc.addPage([595.28,841.89]);const logoScale=Math.min(105/logo.width,48/logo.height);page.drawImage(logo,{x:42,y:772,width:logo.width*logoScale,height:logo.height*logoScale});text('LAPORAN PELAKSANAAN TRAINING',170,800,13,true,blue);text('PT SARANA ANDALAN ELEKTRIKA',170,781,9,false,grey);page.drawLine({start:{x:42,y:756},end:{x:553,y:756},thickness:1,color:blue});y=733;}
    function paragraph(t,size=10){for(const line of wrap(t,505,size)){if(y<65)newPage();text(line,42,y,size);y-=16;}y-=5;}
    function tableHeader(){['No.','Nama peserta','Bagian','Pre','Post','Delta'].forEach((h,i)=>text(h,[43,70,262,402,452,502][i],y,9,true,blue));y-=12;page.drawLine({start:{x:42,y},end:{x:553,y},thickness:.6,color:grey});y-=17;}
    newPage();paragraph(data.session.title,16);paragraph(`Customer: ${data.session.customer}`);paragraph(`Project: ${data.session.project_no} | Status: ${phaseLabel[data.session.phase]}`);paragraph(`Dicetak: ${new Date().toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})} WIB`);
    const people=data.participants,pre=people.map(p=>score(attempt(p,'pre'))).filter(n=>n!=null),post=people.map(p=>score(attempt(p,'post'))).filter(n=>n!=null),paired=people.filter(p=>score(attempt(p,'pre'))!=null&&score(attempt(p,'post'))!=null);
    y-=5;paragraph('RINGKASAN ASSESSMENT',11);paragraph(`${people.length} peserta terdaftar | ${data.question_count} soal pilihan ganda | Skala nilai 0-100`);paragraph(`Pre-test: ${pre.length} selesai; rata-rata ${format(avg(pre))}. Post-test: ${post.length} selesai; rata-rata ${format(avg(post))}.`);paragraph(`Rata-rata peningkatan: ${format(avg(paired.map(p=>score(attempt(p,'post'))-score(attempt(p,'pre')))))} poin (${paired.length} peserta dengan kedua test selesai).`);paragraph('Metode: soal pre-test dan post-test sama. Nilai = jawaban benar / jumlah soal x 100. Jawaban kosong bernilai 0. Tanda - berarti belum ada nilai; peningkatan = post-test dikurangi pre-test.');y-=8;tableHeader();
    for(const [i,p] of people.entries()){
      const names=wrap(p.name,178,9),deps=wrap(p.department,126,9),height=Math.max(names.length,deps.length)*13+13;
      if(y-height<70){newPage();tableHeader();}
      text(i+1,43,y,9);names.forEach((s,j)=>text(s,70,y-j*13,9));deps.forEach((s,j)=>text(s,262,y-j*13,9));const a=score(attempt(p,'pre')),b=score(attempt(p,'post'));text(a==null?'-':format(a),402,y,9);text(b==null?'-':format(b),452,y,9);text(a!=null&&b!=null?format(b-a):'-',502,y,9);y-=height;page.drawLine({start:{x:42,y:y+12},end:{x:553,y:y+12},thickness:.25,color:grey});
    }
    if(!people.length)paragraph('Belum ada peserta terdaftar.');
    newPage();paragraph('PERBANDINGAN DURASI ASSESSMENT',11);
    paragraph('Durasi diambil dari selisih waktu mulai dan kirim hasil pada server. Durasi yang belum tercatat ditampilkan kosong.');
    const pairedDurations=people.filter(p=>completionSeconds(attempt(p,'pre'))!=null&&completionSeconds(attempt(p,'post'))!=null);
    paragraph('Pasangan durasi lengkap: '+pairedDurations.length+' peserta.');
    function durationHeader(){['Nama peserta','Pre-test','Post-test','Perbandingan'].forEach((h,i)=>text(h,[42,267,342,420][i],y,9,true,blue));y-=24;}
    durationHeader();
    for(const p of people){
      const a=completionSeconds(attempt(p,'pre')),b=completionSeconds(attempt(p,'post')),names=wrap(p.name,210,9),comparison=wrap(durationComparison(a,b),125,9),h=Math.max(names.length,comparison.length)*13+12;
      if(y-h<65){newPage();durationHeader();}
      names.forEach((t,i)=>text(t,42,y-i*13,9));text(a==null?'-':durationText(a),267,y,9);text(b==null?'-':durationText(b),342,y,9);comparison.forEach((t,i)=>text(t,420,y-i*13,9));y-=h;
    }
    y-=24;if(y<170)newPage();paragraph('PENGESAHAN',11);text('Trainer / SAE',60,y);text('Perwakilan customer',350,y);y-=65;text('(________________________)',60,y);text('(________________________)',350,y);
    await TrainingAttendance.appendReport(doc,data,{font,bold,logo});
    doc.getPages().forEach((p,i)=>{p.drawText(`SAE ENERGY | Project ${clean(data.session.project_no)}`,{x:42,y:30,size:8,font,color:grey});p.drawText(`${i+1} / ${doc.getPageCount()}`,{x:p.getWidth()-85,y:30,size:8,font,color:grey});});
    download(await doc.save(),`Laporan_Training_${session}_${new Date().toISOString().slice(0,10)}.pdf`,'application/pdf');
  }
  if($('participantLink'))$('participantLink').href=`training.html?session=${encodeURIComponent(session)}`;
  show('participantView',!trainer);show('trainerView',trainer);if($('joinCode'))$('joinCode').value=params.get('code')||'';
  if(!trainer)TrainingRoster.init({api});
  $('registerForm')?.addEventListener('submit',e=>{e.preventDefault();run(e.submitter,async()=>{if(!token){token=crypto.randomUUID()+crypto.randomUUID();localStorage.setItem(key,token);}let data=await api('register',{token,...TrainingRoster.registration(),join_code:$('joinCode').value.trim().toUpperCase()});data=await TrainingAttendance.afterRegister(data,{api,token});renderParticipant(data);});});
  $('loginForm')?.addEventListener('submit',e=>{e.preventDefault();run(e.submitter,async()=>{const result=await api('login',{username:$('username').value.trim(),password:$('password').value});trainerToken=result.token;sessionStorage.setItem(trainerKey,trainerToken);$('password').value='';await refresh();});});
  $('startTest')?.addEventListener('click',e=>run(e.currentTarget,async()=>{renderParticipant(await api('start',{token}));window.scrollTo({top:0,behavior:'smooth'});}));
  $('examForm')?.addEventListener('change',e=>{if(!e.target.dataset.question)return;answers[e.target.dataset.question]=Number(e.target.value);dirty=true;persistDraft();updateCount();$('saveStatus').textContent='Menyimpan jawaban…';scheduleSave();});
  $('examForm')?.addEventListener('submit',e=>{e.preventDefault();finish().catch(e=>notice(e.message));});
  $('phaseForm')?.addEventListener('input',()=>{$('phaseForm').dataset.edited='1';});
  $('phaseForm')?.addEventListener('submit',e=>{e.preventDefault();const reopening=state?.session.phase==='finished'&&$('phase').value!=='finished';const message=reopening?'Buka kembali sesi training? Hasil yang sudah dikirim tetap tersimpan. Peserta yang sudah selesai tidak dapat mengulang test yang sama.':'Terapkan tahap ini? Test yang sedang berjalan akan diakhiri berdasarkan jawaban terakhir tersimpan.';if(!confirm(message))return;run(e.submitter,async()=>{const result=await api('configure',{phase:$('phase').value,duration_minutes:Number($('duration').value)});delete $('phaseForm').dataset.edited;dashboardReady=false;renderTrainer(result);notice('Tahap dan durasi berhasil diterapkan.');});});
  $('logout')?.addEventListener('click',e=>run(e.currentTarget,async()=>{await api('logout');trainerToken='';sessionStorage.removeItem(trainerKey);show('dashboard',false);show('trainerLogin',true);}));
  $('refresh')?.addEventListener('click',()=>refresh());
  $('downloadPdf')?.addEventListener('click',e=>run(e.currentTarget,report));
  $('copyLink')?.addEventListener('click',e=>run(e.currentTarget,async()=>{await navigator.clipboard.writeText(joinUrl);notice('Tautan peserta disalin.');}));
  $('attendanceQrDay')?.addEventListener('change',()=>renderTrainer(state));
  $('attendanceQrAction')?.addEventListener('change',()=>renderTrainer(state));
  $('downloadQr')?.addEventListener('click',()=>download(qrSvg,`QR_Training_${session}.svg`,'image/svg+xml'));
  window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  setInterval(tick,1000);setInterval(()=>{if(!document.hidden)refresh();if(examKey&&Date.now()-lastSync>15000)$('connection').textContent='Koneksi terputus. Jawaban disimpan di perangkat; tetap buka halaman ini.';},3000);
  refresh();
})();


