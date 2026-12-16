/* Trainer-only presentation. All scores, questions and answer keys are derived from the
   existing authenticated trainer response. No write requests, participant changes or checkout. */
(() => {
  'use strict';
  const old = window.TrainingDoorprize;
  if (!old || document.body.dataset.trainingRole !== 'trainer') return;
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const games = [
    ['shopping','Belanja Engineer'], ['setup','Setting Unit'], ['monitor','Monitoring & Alarm'],
    ['care','Perawatan Unit'], ['safety','Safety & APD']
  ];
  const fmt = ms => ms == null || !Number.isFinite(Number(ms)) ? '—' :
    String(Math.floor(Number(ms)/60000)).padStart(2,'0') + ':' + (Number(ms)%60000/1000).toFixed(2).padStart(5,'0');
  const number = n => Number(n).toLocaleString('id-ID',{maximumFractionDigits:2});
  const stamp = () => new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  let latest=null, tab='score', chosen='', page=0, returnFocus=null, signature='';
  const rounds = () => games.map(([key,title]) => {
    const all=(latest?.doorprize_rounds||[]).filter(r=>r.game_key===key);
    return {key,title,round:all.sort((a,b)=>Number(b.sequence)-Number(a.sequence))[0]};
  });
  const people = () => (latest?.participants||[]).filter(p=>p.attendance?.records?.some(r=>Number(r.day_no)===2)&&String(p.name||'').trim().toLowerCase()!=='test');
  const answer = (p,r) => p.attendance?.doorprize?.find(a=>a.round_id===r?.id);
  const result = (p,r) => {
    if(r?.state!=='closed')return null;
    const a=answer(p,r);
    return {points:a?.submitted_at&&a.correct===true?100:0,submitted:!!a?.submitted_at,time:a?.submitted_at&&a.elapsed_ms!=null?Number(a.elapsed_ms):null,penalty:a?.penalty_ms==null?0:Number(a.penalty_ms)};
  };
  function rankings(){
    const list=rounds(), closed=list.filter(g=>g.round?.state==='closed').length;
    const rows=people().map(p=>{
      const cells=list.map(g=>result(p,g.round));
      return {p,cells,points:cells.reduce((s,a)=>s+(a?.points||0),0),
        completed:cells.filter(a=>a?.points===100).length,
        time:cells.reduce((s,a)=>s+(a?.time||0),0),timed:cells.some(a=>a?.time!=null)};
    }).sort((a,b)=>b.points-a.points||a.time-b.time||String(a.p.name).localeCompare(String(b.p.name),'id'));
    let rank=0,prev;
    for(const r of rows){if(!prev||r.points!==prev.points||r.time!==prev.time)rank++;r.rank=r.points>0?rank:'—';prev=r;}
    return {list,closed,rows};
  }
  const principles={
    shopping:[
      'Spesifikasi rectifier mengikuti karakteristik sumber dan desain unit.',
      'Spesifikasi output harus mengikuti tegangan, fase, dan kebutuhan beban.',
      'Pastikan charger, kontrol, proteksi dan karakteristik baterai kompatibel. Jangan mencampur kimia baterai.',
      'Untuk direct bypass, cocokan tegangan, fase, frekuensi dan persyaratan sinkronisasi dengan desain UPS.',
      'Hitung jumlah sel seri dan tegangan nominal per blok. Evaluasi rentang tegangan inverter; klarifikasi bila jumlah blok tidak bulat.'
    ],
    setup:[
      'Tegangan bank = jumlah sel seri × set point per sel. Gunakan data pabrikan baterai dan setting sheet yang berlaku.',
      'Kapasitas Ah string paralel dijumlahkan. Batas charge = persentase yang disetujui × kapasitas total.',
      'Batas arus rectifier berbeda dari batas arus baterai. Verifikasi rating dan setting sheet.',
      'Tegangan inverter mengikuti spesifikasi output dan beban. Nilai latihan bukan otomatis set point unit CEG aktual.'
    ],
    monitor:[
      'Alarm input tidak selalu berarti sumber padam. Periksa kondisi aktual sebelum reset.',
      'Beban menyala tidak membuktikan jalur backup siap.',
      'Gangguan pendinginan perlu ditangani sesuai SOP; evaluasi tren temperatur dan beban.',
      'Bedakan indikasi HMI dengan tegangan aktual. Jangan mengubah set point tanpa verifikasi.',
      'Pembacaan suhu tidak sah harus ditangani, bukan diganti dengan asumsi.',
      'Gangguan isolasi harus dilokalisasi secara terkoordinasi; jangan membuat sambungan DC ke earth atau memutus feeder sembarangan.',
      'Identifikasi sumber aktual beban. Jangan memaksa transfer ke inverter yang masih fault.'
    ],
    care:[
      'Ikuti SOP, isolasi energi dan metode pembersihan komponen yang disetujui.',
      'Perhatikan tegangan, daya dan tipe fitting.',
      'Ikuti petunjuk pabrikan baterai; terminal tetap berpotensi bertegangan.',
      'Selain tegangan dan ukuran, verifikasi airflow, arah, arus dan konektor.',
      'Rating arus, tegangan DC, kurva, ukuran dan breaking capacity harus sesuai drawing.'
    ],
    safety:[
      'Identifikasi kondisi tidak aman sebelum mulai bekerja.',
      'APD dipilih berdasarkan bahaya dan kondisi kelayakannya. Skenario gudang bukan persyaratan APD kerja listrik.',
      'Perbaiki kondisi tidak aman atau laporkan sebelum pekerjaan dilanjutkan.',
      'Seluruh sumber energi, baterai, bypass dan energi tersimpan perlu diisolasi dan diverifikasi aman oleh personel berwenang.',
      'Ikuti prosedur evakuasi dan arahan petugas; jangan kembali mengambil barang.'
    ]
  };
  function stageData(r,i){
    const q=r.game_config?.stages?.[i], a=r.game_solution?.stages?.[i];
    if(!q||a==null)return null;
    let title=q.title||q.label||q.alarm||q.q||'Misi '+(i+1), prompt=q.q||q.prompt||q.caption||q.context||q.brief||'', brief=q.brief||q.scenario||'', lines=[];
    const from=(arr,id)=>Array.isArray(arr)?(arr.find(v=>Array.isArray(v)?v[0]===id:v.id===id)):null;
    const label=(arr,id)=>{let x=from(arr,id);return x?(Array.isArray(x)?(arr===q.tools?x[2]:x[1]):x.label):null;};
    if(r.game_key==='shopping')lines=(Array.isArray(a)?a:[]).map(id=>label(q.cards,id)).filter(Boolean);
    else if(r.game_key==='setup'&&a.target!=null)lines=[number(a.target)+' '+(q.unit||'')];
    else if(r.game_key==='monitor'){lines=[q.checks?.[a.check]&&'Pemeriksaan: '+q.checks[a.check],q.actions?.[a.action]&&'Tindakan: '+q.actions[a.action]].filter(Boolean);brief=q.inspection||brief;}
    else if(r.game_key==='care'){let x=a.tool?label(q.tools,a.tool):label(q.parts,a.part);if(x)lines=[x];}
    else if(r.game_key==='safety')lines=(Array.isArray(a)?a:[a]).map(id=>label(q.items,id)).filter(Boolean);
    return {title,prompt,brief,lines,principle:principles[r.game_key]?.[i]||'Ikuti parameter dan prosedur yang disetujui.'};
  }
  function install(){
    if($('gameReviewOverlay'))return;
    const style=document.createElement('style');
    style.textContent=`
#gameReviewOverlay[hidden]{display:none!important}
#gameReviewOverlay{position:fixed;inset:0;z-index:10000;background:#081c2e;color:#eef6ff;display:flex;flex-direction:column;font-family:system-ui,sans-serif;overflow:auto;padding:clamp(14px,2vw,32px);gap:16px}
#gameReviewOverlay *{box-sizing:border-box} #gameReviewOverlay button{font:inherit;cursor:pointer;background:#17384f;color:#eff7fa;border:1px solid #41667c;border-radius:9px;padding:10px 16px;min-height:42px;font-weight:650}
#gameReviewOverlay button.active{background:#0c8b9e;border-color:#50c5c9;color:white} #gameReviewOverlay button:disabled{opacity:.4;cursor:not-allowed}
.gr-header,.gr-tools,.gr-tabs,.gr-nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap}#gameReviewOverlay .gr-header{justify-content:space-between;border-bottom:1px solid #28485f;padding:0 0 14px;background:transparent;flex-shrink:0}.gr-tabs{margin-left:0}#grGame{width:auto;max-width:100%}.gr-brand{font-size:13px;text-transform:uppercase;letter-spacing:.12em;color:#8ed8e1;font-weight:700}.gr-header h1{font-size:clamp(25px,3vw,42px);margin:3px 0;color:white;line-height:1.1}
.gr-caption{color:#b0c7d7;font-size:clamp(12px,1.2vw,17px);margin:0}.gr-status{font-weight:650;color:#83e6cb}.gr-content{flex:1;min-height:0;display:flex;flex-direction:column;gap:16px}.gr-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.gr-kpi{padding:14px 18px;border:1px solid #2c5067;background:#102c40;border-radius:12px}.gr-kpi strong{display:block;font-size:clamp(24px,3vw,42px);color:#e6fbff}.gr-kpi span{color:#b0c7d7;font-size:14px}
.gr-board{overflow:auto;max-height:100%;border:1px solid #294c63;border-radius:12px}.gr-board table{border-collapse:collapse;width:100%;min-width:920px;background:#10283b;color:#eef6ff;font-size:clamp(13px,1.15vw,18px);font-variant-numeric:tabular-nums}.gr-board th,.gr-board td{padding:7px 8px;line-height:1.25;text-align:center;border-bottom:1px solid #2a465a;white-space:nowrap}.gr-board th{position:sticky;top:0;background:#173b52;color:#a8dce3;z-index:1;font-size:12px;text-transform:uppercase;letter-spacing:.025em}.gr-board th:nth-child(2),.gr-board td:nth-child(2){text-align:left;min-width:140px;white-space:normal}.gr-board tr:nth-child(even) td{background:#142e42}.gr-board td small,.gr-board th small{display:block;text-transform:none;font-weight:400;font-size:11px;color:#acc5d5}.gr-board .gr-points{color:#86ead1;font-weight:800;font-size:1.12em}.gr-board .gr-pending{color:#7895a7}.gr-board .gr-zero{color:#f5bc92}.gr-board .gr-rank{font-size:1.15em;font-weight:800;color:#f4d277}.gr-board .gr-total{font-size:1.25em;font-weight:800;color:white}
.gr-slide{flex:1;display:flex;flex-direction:column;justify-content:center;gap:16px;max-width:1360px;width:100%;margin:auto}.gr-slide h2{font-size:clamp(27px,3.4vw,47px);line-height:1.13;margin:0;color:white}.gr-slide p{font-size:clamp(18px,2vw,27px);line-height:1.35;margin:0;color:#cfdfeb}.gr-answer{background:#103c40;border:1px solid #318c87;border-radius:14px;padding:clamp(16px,2vw,28px);color:#b2ffdf}.gr-answer h3,.gr-principle h3{font-size:14px;text-transform:uppercase;letter-spacing:.07em;margin:0 0 11px;color:#7dead1}.gr-answer ul{padding-left:1.3em;margin:0;font-size:clamp(20px,2.35vw,35px);line-height:1.25;font-weight:700}.gr-answer li+li{margin-top:8px}.gr-principle{padding:14px 20px;border-left:4px solid #f6bc64;background:#172f40;border-radius:7px}.gr-principle h3{color:#ffd289}.gr-principle p{font-size:clamp(16px,1.8vw,24px)}.gr-nav{justify-content:space-between;position:sticky;bottom:0;background:#081c2e;padding-top:8px}.gr-divider{color:#8aaabf}
#gameReviewTrigger{background:#087e8e!important;color:#fff!important;border:1px solid #087e8e!important}
@media(max-width:650px){.gr-kpis{grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}.gr-kpi{padding:9px}.gr-kpi span{font-size:11px}.gr-header{align-items:flex-start}.gr-tools{gap:6px}.gr-header button,.gr-tabs button{padding:8px 10px;font-size:12px}.gr-slide{justify-content:flex-start}.gr-board{min-height:240px}}
`;
    document.head.append(style);
    const overlay=document.createElement('section');overlay.id='gameReviewOverlay';overlay.hidden=true;overlay.setAttribute('role','dialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-label','Scoreboard dan pembahasan game');
    overlay.innerHTML='<header class="gr-header"><div><div class="gr-brand">SAE ENERGY · Training & Assessment</div><h1 id="grTitle">Scoreboard 5 Game</h1><p id="grSub" class="gr-caption"></p></div><div class="gr-tools"><button type="button" id="grFullscreen">Layar penuh</button><button type="button" id="grClose">Kembali ke trainer</button></div></header><nav class="gr-tabs" id="grTabs" aria-label="Jenis tampilan"><button type="button" data-tab="score">Scoreboard 5 Game</button><button type="button" data-tab="review">Pembahasan</button><span class="gr-caption" id="grUpdate"></span></nav><div id="grContent" class="gr-content"></div>';
    document.body.append(overlay);
    $('grClose').onclick=close;
    $('grFullscreen').onclick=async()=>{try{if(document.fullscreenElement===overlay)await document.exitFullscreen();else await overlay.requestFullscreen();}catch{ $('grUpdate').textContent='Mode layar penuh tidak tersedia; gunakan F11 pada browser.';}};
    document.addEventListener('fullscreenchange',()=>{$('grFullscreen').textContent=document.fullscreenElement===overlay?'Keluar layar penuh':'Layar penuh';});
    $('grTabs').onclick=e=>{const b=e.target.closest('button[data-tab]');if(!b)return;tab=b.dataset.tab;page=0;render(true);};
    document.addEventListener('keydown',e=>{if(overlay.hidden)return;if(e.key==='Escape'&&!document.fullscreenElement){close();return;}if(tab!=='review'||e.target.tagName==='SELECT'||e.target.tagName==='INPUT'||e.target.tagName==='BUTTON')return;if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1);}});
    const observer=new MutationObserver(()=>{if($('dashboard')?.hidden&&!overlay.hidden){close();latest=null;}});
    if($('dashboard'))observer.observe($('dashboard'),{attributes:true,attributeFilter:['hidden']});
  }
  function open(mode='score'){
    if(!latest||$('dashboard')?.hidden)return;install();returnFocus=document.activeElement;tab=mode;page=0;$('gameReviewOverlay').hidden=false;render(true);$('grClose').focus();
  }
  function close(){const o=$('gameReviewOverlay');if(!o)return;o.hidden=true;$('grContent').replaceChildren();signature='';if(document.fullscreenElement===o)document.exitFullscreen().catch(()=>{});if(returnFocus?.isConnected)returnFocus.focus();}
  function status(r){return r?.state==='closed'?'Selesai':r?.state==='released'?'Berlangsung':'Belum dibuka';}
  function renderScore(){
    const {list,closed,rows}=rankings(), total=rows.reduce((s,r)=>s+r.completed,0);
    const headers=list.map((g,i)=>'<th scope="col">'+(i+1)+'. '+esc(g.title)+'<small>'+status(g.round)+'</small></th>').join('');
    const cells=r=>r.cells.map(a=>a==null?'<td class="gr-pending">—</td>':a.points?'<td class="gr-points">100<small>'+fmt(a.time)+'</small></td>':'<td class="gr-zero">0<small>'+(a.submitted?'Salah':'Belum selesai')+'</small></td>').join('');
    $('grContent').innerHTML='<div class="gr-kpis"><div class="gr-kpi"><strong>'+closed+'/5</strong><span>Game ditutup</span></div><div class="gr-kpi"><strong>'+rows.length+'</strong><span>Peserta hadir Hari 2</span></div><div class="gr-kpi"><strong>'+total+'</strong><span>Game diselesaikan benar</span></div></div><div class="gr-board"><table><thead><tr><th scope="col">Posisi</th><th scope="col">Peserta</th>'+headers+'<th scope="col">Poin<small>Maks. 500</small></th><th scope="col">Total waktu<small>Termasuk penalti</small></th></tr></thead><tbody>'+ (rows.map(r=>'<tr><td class="gr-rank">'+(closed?r.rank:'—')+'</td><td><strong>'+esc(r.p.name)+'</strong><small>'+esc(r.p.department)+'</small></td>'+cells(r)+'<td class="gr-total">'+(closed?r.points:'—')+'</td><td>'+fmt(r.timed?r.time:null)+'</td></tr>').join('')||'<tr><td colspan="9">Belum ada peserta hadir.</td></tr>')+'</tbody></table></div><p class="gr-caption">100 poin per game selesai benar. Peringkat berdasarkan poin tertinggi, lalu total waktu tercepat (termasuk penalti). Hanya ronde terakhir dari tiap jenis game yang dihitung setelah ditutup. Peserta Test tidak disertakan. Scoreboard ini tidak mencatat absen keluar.</p>';
  }
  function getClosed(){return rounds().filter(g=>g.round?.state==='closed');}
  function current(){const closed=getClosed();if(!closed.some(g=>g.key===chosen)){chosen=closed[0]?.key||'';page=0;}return closed.find(g=>g.key===chosen);}
  function move(delta){const g=current();if(!g)return;const n=g.round.game_config?.stages?.length||0;if(!n)return;const p=page+delta;if(p>=0&&p<n)page=p;else{const list=getClosed(),idx=list.findIndex(x=>x.key===g.key)+delta;if(list[idx]){chosen=list[idx].key;page=delta<0?Math.max(0,(list[idx].round.game_config?.stages?.length||1)-1):0;}}render(true);}
  function renderReview(){
    const closed=getClosed(),g=current();
    if(!g){$('grContent').innerHTML='<div class="gr-slide"><h2>Belum ada game selesai</h2><p>Pembahasan baru tersedia setelah trainer menutup ronde.</p></div>';return;}
    const r=g.round,n=r.game_config?.stages?.length||0;page=Math.max(0,Math.min(page,n-1));
    const options=rounds().map(g=>'<option value="'+g.key+'" '+(g.key===chosen?'selected ':'')+(g.round?.state!=='closed'?'disabled':'')+'>'+esc(g.title)+' · '+status(g.round)+'</option>').join('');
    const attempts=people().map(p=>result(p,r)), done=attempts.filter(x=>x?.points===100).length, penalties=attempts.filter(x=>x?.penalty>0).length;
    const s=stageData(r,page);
    $('grContent').innerHTML='<div class="gr-tools"><label for="grGame" class="gr-caption">Pilih game</label><select id="grGame" style="font-size:16px;padding:10px;border-radius:8px;background:#17384f;color:white;border:1px solid #41667c">'+options+'</select><span class="gr-caption">'+done+' / '+attempts.length+' selesai benar · '+penalties+' peserta terkena penalti</span></div>'+
    (s?'<article class="gr-slide"><div class="gr-brand">Misi '+(page+1)+' dari '+n+'</div><h2>'+esc(s.title)+'</h2>'+(s.prompt&&s.prompt!==s.title?'<p>'+esc(s.prompt)+'</p>':'')+(s.brief&&s.brief!==s.prompt?'<p>'+esc(s.brief)+'</p>':'')+'<div class="gr-answer"><h3>Jawaban yang benar</h3><ul>'+ (s.lines.length?s.lines.map(x=>'<li>'+esc(x)+'</li>').join(''):'<li>Jawaban tidak tersedia pada data ronde.</li>')+'</ul></div><div class="gr-principle"><h3>Poin pembahasan trainer</h3><p>'+esc(s.principle)+'</p></div></article>':'<article class="gr-slide"><h2>Materi ronde belum tersedia</h2><p>Ronde ini tidak menggunakan konfigurasi latihan yang didukung.</p></article>')+
    '<div class="gr-nav"><button id="grPrev" '+(page===0&&closed[0]?.key===chosen?'disabled':'')+'>← Sebelumnya</button><span class="gr-caption">'+esc(g.title)+' · '+(n?page+1:0)+' / '+n+'</span><button id="grNext" '+(page>=n-1&&closed.at(-1)?.key===chosen?'disabled':'')+'>Selanjutnya →</button></div>';
    $('grGame').onchange=e=>{chosen=e.target.value;page=0;render(true);};$('grPrev').onclick=()=>move(-1);$('grNext').onclick=()=>move(1);
  }
  function render(force=false){
    if(!$('gameReviewOverlay')||$('gameReviewOverlay').hidden||!latest)return;
    const sig=JSON.stringify([latest.doorprize_rounds,people().map(p=>[p.id,p.name,p.department,p.attendance?.doorprize]),tab,chosen,page]);
    if(!force&&sig===signature)return;signature=sig;
    $('grTitle').textContent=tab==='score'?'Scoreboard 5 Game':'Pembahasan Game';
    $('grSub').textContent=(latest.session?.title||'Training')+' · Hari 2 · '+(rounds().every(g=>g.round?.state==='closed')?'HASIL LENGKAP':'HASIL SEMENTARA');
    $('grUpdate').textContent='Diperbarui '+stamp()+' WIB';
    $('grTabs').querySelectorAll('button[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-pressed',String(b.dataset.tab===tab));});
    if(tab==='score')renderScore();else renderReview();
  }
  const original=old.trainer;
  old.trainer=function(data,ctx){
    const value=original.call(this,data,ctx);
    try{
      latest=data;install();
      if(!$('gameReviewTrigger')&&$('doorMonitor')){
        const b=document.createElement('button');b.id='gameReviewTrigger';b.type='button';b.textContent='Scoreboard 5 Game';b.onclick=()=>open('score');$('doorMonitor').after(b);
        const c=document.createElement('button');c.id='gameDiscussionTrigger';c.type='button';c.className='secondary';c.textContent='Pembahasan';c.onclick=()=>open('review');b.after(c);
      }
      if($('gameDiscussionTrigger'))$('gameDiscussionTrigger').disabled=!rounds().some(g=>g.round?.state==='closed');
      render();
    }catch(e){console.error('Training game review:',e);}
    return value;
  };
})();
