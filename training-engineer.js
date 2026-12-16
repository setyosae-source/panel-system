window.TrainingEngineer=(()=>{'use strict';
const batteryArt=(x,y,w=72)=>`<g transform="translate(${x} ${y})" class="scene-shadow"><path d="M0 12L12 3H${w-4}L${w+7} 12V64L${w-4} 73H0Z" fill="#3f6078" stroke="#6e99ad"/><path d="M0 13H${w-4}V72M${w-4} 13L${w+7} 3" fill="none" stroke="#aac1cd"/><rect x="10" y="-2" width="13" height="12" rx="3" fill="#f9666d"/><rect x="${w-25}" y="-2" width="13" height="12" rx="3" fill="#6fcbf9"/><text x="16" y="7" font-size="10" text-anchor="middle" fill="white">+</text><text x="${w-19}" y="7" font-size="10" text-anchor="middle" fill="white">−</text><path d="M${w/2+5} 23L${w/2-12} 43H${w/2}L${w/2-4} 59L${w/2+14} 37H${w/2+2}Z" fill="#ffe589"/></g>`;
function visualCard(label,detail,x,y,color='#47dbf1'){return `<g transform="translate(${x} ${y})"><rect width="126" height="85" rx="11" fill="#0c2940" stroke="${color}" stroke-width="2"/><rect x="7" y="7" width="112" height="9" rx="4" fill="${color}" opacity=".25"/><text x="63" y="41" fill="${color}" text-anchor="middle" font-size="13" font-weight="800">${label}</text><text x="63" y="64" fill="#deefff" text-anchor="middle" font-size="11">${detail}</text></g>`;}
function visualFrame(title,body,caption){return `<figure class="case-illustration"><figcaption>${title}</figcaption><svg viewBox="0 0 600 215" role="img" aria-label="${title}"><defs><marker id="visualArrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto"><path d="M0 0L6 3L0 6" fill="#4ee6cc"/></marker></defs>${body}</svg><small>${caption}</small></figure>`;}
function visualLink(x,y,xx,yy,color='#4ee6cc'){return `<path d="M${x} ${y}L${xx} ${yy}" fill="none" stroke="${color}" stroke-width="4" marker-end="url(#visualArrow)"/>`;}
function caseIllustration(kind,index,task,progress,value){if(window.TrainingEngineerArt)return window.TrainingEngineerArt.render(kind,index,task,progress,value);return legacyCaseIllustration(kind,index);}
function legacyCaseIllustration(kind,index){
 if(kind==='shopping'){
 const drawings=[
 visualCard('VARIAN SUMBER A','1~ AC',30,20)+visualCard('VARIAN SUMBER B','3~ AC',30,120)+visualCard('KATALOG UPS','Pilih varian yang sesuai',438,70)+visualLink(165,62,426,97)+visualLink(165,162,426,128),
 visualCard('BEBAN A','1 fase',75,62)+visualCard('BEBAN B','3 fase',391,62)+`<text x="300" y="109" text-anchor="middle" fill="#ffe08a" font-size="24">UPS ?</text>`,
 batteryArt(60,70)+batteryArt(260,70)+batteryArt(460,70)+`<text x="95" y="180" text-anchor="middle" fill="#cbf7ff" font-size="14">VRLA</text><text x="295" y="180" text-anchor="middle" fill="#cbf7ff" font-size="14">NiCd</text><text x="495" y="180" text-anchor="middle" fill="#cbf7ff" font-size="14">Li-ion</text>`,
 visualCard('RECTIFIER','Input 3 fase',20,35)+visualCard('INVERTER','Output 1 fase',235,35)+visualCard('BEBAN','230 VAC · 1 fase',450,35)+visualLink(146,78,228,78)+visualLink(361,78,444,78)+`<path d="M20 170H510V127" fill="none" stroke="#ffd166" stroke-width="3" stroke-dasharray="8 6"/><text x="260" y="161" text-anchor="middle" fill="#ffd166" font-size="15">SUPLAI BYPASS ?</text>`,
 batteryArt(60,75,95)+visualCard('SATU BLOK','6 sel × 2 V',236,67)+visualCard('TARGET BANK','Tepat 220 V nominal',440,67)+`<text x="300" y="190" text-anchor="middle" fill="#ffe08a" font-size="14">Jumlah sel dan blok harus cocok dengan desain unit.</text>`
 ];return visualFrame('LIHAT KEBUTUHAN CUSTOMER',drawings[index],'Ilustrasi spesifikasi • pilih kartu yang sesuai.');
 }
 if(kind==='setup'){
 const drawings=[
 batteryArt(45,75)+visualCard('BANK VRLA','18 blok · 6 sel/blok',230,65)+visualCard('FLOATING/SEL','2,30 V',435,65)+visualLink(125,108,222,108)+`<text x="300" y="190" text-anchor="middle" fill="#ffe08a" font-size="14">Nominal sel 2 V • hitung jumlah sel aktual.</text>`,
 [30,230,430].map(x=>batteryArt(x,60)+`<text x="${x+35}" y="160" text-anchor="middle" fill="#cbf7ff" font-size="15">250 Ah</text>`).join('')+`<path d="M65 165V183H465V165" fill="none" stroke="#4ee6cc" stroke-width="3"/><text x="300" y="207" text-anchor="middle" fill="#ffe08a" font-size="13">3 string paralel • batas charge latihan: 10%</text>`,
 visualCard('NAMEPLATE','Rectifier maks. 250 A',35,62)+visualCard('SETTING SHEET','Batas total = rating',236,62)+visualCard('HMI','Current limit = ?',438,62)+visualLink(161,105,229,105)+visualLink(362,105,431,105),
 visualCard('INVERTER','V output = ?',80,62)+visualCard('BEBAN AC','230 V · 1 fase',395,62)+visualLink(206,105,388,105)
 ];return visualFrame('BACA DATA UNIT SEBELUM MENGATUR',drawings[index],'Angka adalah data latihan; HMI di bawah merupakan simulasi.');
 }
 const m=monitorCases[index],a=m.alarm;let drawing='';
 if(a.includes('EARTH'))drawing=visualCard('BUS DC +','Gangguan isolasi?',30,25,'#ffb56b')+visualCard('BUS DC −','Sistem DC',440,25)+`<path d="M156 67H300V128L291 136L309 148L291 160L300 170V180M270 183H330M280 193H320M290 203H310" fill="none" stroke="#ff8c74" stroke-width="4"/><text x="322" y="143" fill="#ffb99e" font-size="13">KE EARTH</text>`;
 else if(a==='INVERTER FAULT')drawing=visualCard('INVERTER','FAULT',35,22,'#ff817f')+visualCard('BEBAN','Tersuplai bypass',438,65,'#79ffc1')+visualCard('BYPASS','Tersedia & memenuhi',35,120,'#79ffc1')+visualLink(161,162,430,108)+`<path d="M170 48L204 82M204 48L170 82" stroke="#ff817f" stroke-width="5"/>`;
 else if(a.includes('BREAKER'))drawing=visualCard('BATERAI','Cadangan',30,65)+visualCard('RECTIFIER','Beban masih menyala',440,65)+`<path d="M160 107H250M340 107H430M250 107L325 60" fill="none" stroke="#ffcc76" stroke-width="5"/><circle cx="250" cy="107" r="6" fill="#ffe0a0"/><circle cx="340" cy="107" r="6" fill="#ffe0a0"/><text x="300" y="173" text-anchor="middle" fill="#ffe0a0" font-size="15">BREAKER BATERAI TERBUKA</text>`;
 else if(a.includes('FANS'))drawing=fanDrawing(false)+visualCard('TREN SUHU','MENINGKAT ↑',415,65,'#ffc978');
 else if(a.includes('PT100'))drawing=visualCard('PT100','Sensor suhu',30,65)+visualCard('HMI','Suhu: --',440,65,'#ffc978')+`<path d="M160 107H270M330 107H430" stroke="#4ce5d2" stroke-width="4"/><path d="M276 93L293 120L310 93L325 120" stroke="#ff817f" stroke-width="4" fill="none"/><text x="300" y="173" text-anchor="middle" fill="#ffbc94" font-size="14">SINYAL SENSOR TERPUTUS</text>`;
 else if(a.includes('HIGH VOLTAGE'))drawing=visualCard('RECTIFIER','V output ↑',30,65,'#ffb573')+visualCard('HMI','DI ATAS TARGET',236,65,'#ffb573')+visualCard('ALAT ACUAN','Verifikasi',440,65)+visualLink(156,107,229,107)+visualLink(362,107,432,107);
 else drawing=visualCard('SUMBER AC','Dilaporkan tersedia',30,65)+visualCard('INPUT UNIT','Periksa syarat',236,65,'#ffd166')+visualCard('BEBAN','Pantau suplai',440,65)+visualLink(156,107,229,107)+visualLink(362,107,432,107);
 return visualFrame('AMATI KONDISI SISTEM',drawing,'Ilustrasi kasus • kondisi tambahan adalah data simulasi, bukan logika trip otomatis.');
}
function fanDrawing(center=true){const x=center?300:210;return `<g transform="translate(${x} 108)"><rect x="-86" y="-86" width="172" height="172" rx="16" fill="#1c3a50" stroke="#8aa6b9" stroke-width="5"/><circle r="68" fill="#061727" stroke="#55758d" stroke-width="4"/><g class="fan-rotor">${[0,90,180,270].map(a=>`<path d="M0 0C15 -60 65 -58 56 -16C48 5 21 12 0 0Z" transform="rotate(${a})" fill="#5b8098" stroke="#9cb4bf"/>`).join('')}</g><circle r="20" fill="#243f54" stroke="#a0b9c5" stroke-width="3"/>${[-72,72].map(x=>[-72,72].map(y=>`<circle cx="${x}" cy="${y}" r="4" fill="#c1cfd5"/>`).join('')).join('')}</g>`;}

const memories=new Map(),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let monitorCases=[];
const names={shopping:'BELANJA ENGINEER',setup:'SETTING UNIT',monitor:'MONITORING & ALARM',care:'PERAWATAN UNIT'};
function careArt(m,done=false){
 if(m.kind==='dust'||m.kind==='fan')return `<svg viewBox="0 0 600 215">${fanDrawing()}</svg>`;
 if(m.kind==='dustBattery')return `<svg viewBox="0 0 600 215">${batteryArt(178,63,220)}<text x="300" y="183" text-anchor="middle" fill="#a6e9dc" font-size="15">TERMINAL CONTOH TERLINDUNGI</text></svg>`;
 if(m.kind==='lamp')return `<svg viewBox="0 0 600 215"><path d="M255 173H345V193H255Z" fill="#496579"/><path d="M268 169V145C216 99 248 30 300 30S385 99 332 145V169Z" fill="${done?'#ffeaa0':'#244253'}" stroke="#a6bccc" stroke-width="5" class="lamp-glass"/><path d="M282 166V111L273 93M318 166V111L327 93M271 176H329M271 184H329" fill="none" stroke="#859cac" stroke-width="5"/></svg>`;
 return `<svg viewBox="0 0 600 215"><rect x="185" y="75" width="230" height="70" rx="14" fill="#7a8fa0"/><rect x="220" y="75" width="160" height="70" rx="6" fill="#bb7574"/><path d="M240 110H275L285 95L300 125L315 95L325 110H360" fill="none" stroke="#66252a" stroke-width="4"/><text x="300" y="181" text-anchor="middle" fill="#c2edf3" font-size="15">FUSE LATIHAN</text></svg>`;
}
function render(root,q,send){
 const c=q.game.config,kind=c.kind,p=q.game.progress||{},stage=Number(p.stage||0),task=c.stages[stage];if(!task){root.innerHTML='<div class="engineer-game"><h3>✓ Misi selesai</h3></div>';return;}
 if(kind==='monitor')monitorCases=c.stages;
 let m=memories.get(q.round_id);if(m?.animating)return;if(m&&kind==='care'&&m.stage>=0&&stage>m.stage&&root.querySelector('.engineer-bench')){const oldSig=root.dataset.engineer;m.animating=true;root.querySelector('.engineer-bench').classList.add('repaired');root.querySelector('.engineer-art').innerHTML=careArt(c.stages[m.stage],true);root.querySelector('.engineer-game').inert=true;setTimeout(()=>{m.animating=false;if(!root.isConnected||root.dataset.engineer!==oldSig||!root.querySelector('.engineer-game')?.inert)return;m.stage=-1;render(root,q,send);},500);return;}if(!m){m={stage:-1};memories.set(q.round_id,m);}if(m.stage!==stage){m.stage=stage;m.value=kind==='shopping'?[]:kind==='setup'?task.initial:null;m.pending=new Set();m.busy=false;m.selected=null;}m.progress=p;m.send=send;m.penalty=q.game.penalty_ms||0;
 const sig=q.round_id+':'+stage+':'+(p.step||0)+':'+!!p.tool+':'+!!p.removed;
 function feedback(){const f=root.querySelector('.engineer-feedback');if(f)f.textContent=[p.feedback,m.penalty?`Penalti ${m.penalty/1000} detik`:null].filter(Boolean).join(' · ');}
 function paint(){
  root.querySelectorAll('[data-product]').forEach(b=>{const on=m.value.includes(b.dataset.product);b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
  const cart=root.querySelector('.engineer-cart div');if(cart){cart.innerHTML=m.value.length?task.cards.filter(v=>m.value.includes(v[0])).map(v=>'<span class="engineer-cart-item">✓ '+esc(v[1])+'</span>').join(''):'Pilih atau seret kartu ke sini';cart.parentElement.classList.toggle('filled',m.value.length>0);}
  root.querySelectorAll('[data-spare]').forEach(b=>{const on=m.selected===b.dataset.spare;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
  root.querySelectorAll('[data-dust]').forEach(b=>{const removed=(m.progress.cleaned||[]).includes(Number(b.dataset.dust))||m.pending.has(Number(b.dataset.dust));b.classList.toggle('removed',removed);b.disabled=removed;});
  const count=root.querySelector('.engineer-clean-count');if(count)count.textContent=new Set([...(m.progress.cleaned||[]),...m.pending]).size+' / '+task.count+' debu dibersihkan';
 }
 if(root.dataset.engineer===sig){feedback();paint();return;}root.dataset.engineer=sig;
 root.innerHTML=`<section class="engineer-game" data-engineer-kind="${kind}"><div class="engineer-heading"><h3>${names[kind]}</h3><span>Misi ${stage+1} / ${c.stages.length}</span></div><div class="engineer-steps">${c.stages.map((_,i)=>`<i class="${i<stage?'done':i===stage?'active':''}"></i>`).join('')}</div><div class="engineer-surface"></div><p class="engineer-feedback" role="status"></p></section>`;
 const area=root.querySelector('.engineer-surface'),$=s=>area.querySelector(s);
 async function request(action,value,extra={}){
  if(m.busy)return;m.busy=true;const buttons=[...area.querySelectorAll('button')].map(b=>[b,b.disabled]);buttons.forEach(([b])=>b.disabled=true);const f=root.querySelector('.engineer-feedback');if(f)f.textContent='Memeriksa…';
  try{await m.send({kind:action,stage,move_id:crypto.randomUUID(),value,...extra});}catch(e){if(root.querySelector('.engineer-feedback'))root.querySelector('.engineer-feedback').textContent=e.message;}
  finally{m.busy=false;if(root.dataset.engineer===sig){buttons.forEach(([b,disabled])=>{if(b.isConnected)b.disabled=disabled;});paint();}}
 }
 if(kind==='shopping'){
  area.innerHTML=caseIllustration(kind,stage,task,p,m.value)+(task.brief?`<div class="engineer-data">${esc(task.brief)}</div>`:'')+`<h4>${esc(task.q)}</h4><div class="engineer-products">${task.cards.map(([id,label,icon])=>`<button type="button" draggable="true" data-product="${id}" aria-pressed="false"><b>${icon}</b><span>${esc(label)}</span></button>`).join('')}</div><div class="engineer-cart"><strong>🛒 Keranjang spesifikasi</strong><div></div></div><button type="button" class="engineer-submit">Periksa belanja</button>`;
  const choose=id=>{if(m.busy)return;m.value=m.value.includes(id)?m.value.filter(v=>v!==id):[...m.value,id];paint();};area.querySelectorAll('[data-product]').forEach(b=>{b.onclick=()=>choose(b.dataset.product);b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.product);});$('.engineer-cart').ondragover=e=>e.preventDefault();$('.engineer-cart').ondrop=e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(task.cards.some(x=>x[0]===id)&&!m.value.includes(id))choose(id);};$('.engineer-submit').onclick=()=>request('solve',[...m.value]);
 }else if(kind==='setup'){
  area.innerHTML=caseIllustration(kind,stage,task,p,m.value)+`<div class="engineer-data">${esc(task.brief)}</div><h4>${esc(task.q)}</h4><div class="engineer-console"><span>HMI SIMULASI · ${esc(task.label)}</span><div class="engineer-readout"><input class="engineer-number" inputmode="decimal" type="text" aria-label="Nilai setting" value="${m.value}"><b>${esc(task.unit)}</b></div><div class="engineer-knob-controls"><button type="button" data-adjust="-1" aria-label="Kurangi">−</button><div class="engineer-knob"></div><button type="button" data-adjust="1" aria-label="Tambah">+</button></div><input type="range" class="engineer-range" aria-label="Geser setting" min="${task.min}" max="${task.max}" step="${task.step}" value="${m.value}"></div><button type="button" class="engineer-submit">Uji setting</button>`;
  const parse=()=>Number($('.engineer-number').value.trim().replace(',','.'));
  const mirror=()=>{const n=parse();root.querySelectorAll('.art-setting-value').forEach(t=>t.textContent=(Number.isFinite(n)?n.toLocaleString('id-ID',{maximumFractionDigits:2}):'—')+' '+task.unit);};
  const sync=v=>{if(m.busy)return;m.value=Number(Math.max(task.min,Math.min(task.max,v)).toFixed(2));$('.engineer-number').value=m.value;$('.engineer-range').value=m.value;$('.engineer-knob').style.transform='rotate('+(-130+(m.value-task.min)/(task.max-task.min)*260)+'deg)';mirror();};
  area.querySelectorAll('[data-adjust]').forEach(b=>b.onclick=()=>sync((Number.isFinite(parse())?parse():task.initial)+Number(b.dataset.adjust)*task.step));$('.engineer-range').oninput=e=>sync(Number(e.target.value));$('.engineer-number').oninput=()=>{m.value=$('.engineer-number').value;mirror();};$('.engineer-submit').onclick=()=>{const v=parse();if(!$('.engineer-number').value.trim()||!Number.isFinite(v)){root.querySelector('.engineer-feedback').textContent='Isi angka yang valid';return;}request('solve',v);};
 }else if(kind==='monitor'){
  const step=Number(p.step||0),options=step===0?task.checks:task.actions;
  area.innerHTML=caseIllustration(kind,stage,task,p,m.value)+`<div class="engineer-hmi"><small>HMI · SIMULASI ALARM</small><strong>⚠ ${esc(task.alarm)}</strong><span>${esc(task.context)}</span></div><div class="engineer-data">${step===0?'1 · Pemeriksaan':'2 · Tindakan berdasarkan hasil pemeriksaan'}</div>${step===1?`<div class="engineer-inspection">${esc(task.inspection)}</div>`:''}<h4>${step===0?'Pilih pemeriksaan berikutnya.':'Pilih tindakan yang sesuai.'}</h4><div class="engineer-options">${options.map((text,i)=>`<button type="button" data-answer="${i}" aria-pressed="false">${esc(text)}</button>`).join('')}</div>`;
  area.querySelectorAll('[data-answer]').forEach(b=>b.onclick=()=>{area.querySelectorAll('[data-answer]').forEach(x=>{x.classList.toggle('selected',x===b);x.setAttribute('aria-pressed',String(x===b));});request('solve',Number(b.dataset.answer),{step});});
 }else if(kind==='care'){
  const dust=task.kind==='dust'||task.kind==='dustBattery';
  area.innerHTML=`<small class="engineer-maket">MAKET LATIHAN</small><h4>${esc(task.title)}</h4>${!dust?`<div class="engineer-data">${esc(task.caption.replace('Kartu kebutuhan latihan: ','').replace('Kartu latihan: ',''))}</div>`:''}<div class="engineer-bench"><div class="engineer-art ${p.removed?'empty-socket':''}">${careArt(task)}</div><div class="engineer-overlay"></div></div><div class="engineer-care-controls"></div><small class="engineer-maket">Pekerjaan nyata mengikuti SOP lokasi dan pabrikan.</small>`;
  if(dust){
   $('.engineer-care-controls').innerHTML=`<div class="engineer-data">${p.tool?'2 · Usap debu sampai bersih':'1 · Pilih alat yang sesuai'}</div><div class="engineer-tools">${task.tools.map(([id,icon,label])=>`<button type="button" data-tool="${id}" aria-pressed="false"><b>${icon}</b>${esc(label)}</button>`).join('')}</div><p class="engineer-clean-count"></p>`;
   $('.engineer-overlay').innerHTML=Array.from({length:task.count},(_,i)=>`<button type="button" class="engineer-dust" data-dust="${i}" aria-label="Debu ${i+1}" style="left:${24+i*17%52}%;top:${22+i*23%51}%">✦</button>`).join('');
   area.querySelectorAll('[data-tool]').forEach(b=>{b.disabled=!!p.tool;if(p.tool&&b.dataset.tool===(task.kind==='dust'?'brush':'cloth')){b.classList.add('selected');b.setAttribute('aria-pressed','true');}b.onclick=()=>request('tool',b.dataset.tool);});
   let draining=false,held=null;const cursor=document.createElement('span');cursor.className='engineer-tool-cursor';cursor.setAttribute('aria-hidden','true');cursor.textContent=task.kind==='dust'?'🖌':'🧽';$('.engineer-bench').append(cursor);
   function moveTool(e){const r=$('.engineer-bench').getBoundingClientRect();cursor.style.left=(e.clientX-r.left)+'px';cursor.style.top=(e.clientY-r.top)+'px';cursor.classList.add('visible');}
   async function drain(){if(draining||m.busy||!m.pending.size)return;draining=true;try{while(m.pending.size&&m.stage===stage){const batch=[...m.pending].slice(0,10);await request('clean',batch);batch.forEach(id=>m.pending.delete(id));paint();}}finally{draining=false;}}
   const wipe=id=>{if(!m.progress.tool){root.querySelector('.engineer-feedback').textContent='Pilih alat yang sesuai terlebih dahulu';return;}if((m.progress.cleaned||[]).includes(id)||m.pending.has(id))return;m.pending.add(id);paint();drain();};
   area.querySelectorAll('[data-dust]').forEach(b=>b.onclick=()=>wipe(Number(b.dataset.dust)));
   const bench=$('.engineer-bench');const brush=e=>{if(held!==e.pointerId||!m.progress.tool)return;moveTool(e);area.querySelectorAll('[data-dust]:not(.removed)').forEach(b=>{const r=b.getBoundingClientRect();if(Math.hypot(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2)<30)wipe(Number(b.dataset.dust));});};bench.onpointerdown=e=>{if(!m.progress.tool)return;e.preventDefault();held=e.pointerId;try{bench.setPointerCapture(e.pointerId);}catch{}brush(e);};bench.onpointermove=brush;bench.onpointerup=bench.onpointercancel=bench.onlostpointercapture=()=>{held=null;cursor.classList.remove('visible');};
  }else{
   $('.engineer-overlay').innerHTML=p.removed?'<div class="engineer-socket">DUDUKAN KOSONG</div>':'<button type="button" class="engineer-remove">Lepas komponen lama</button>';
   $('.engineer-care-controls').innerHTML=`<div class="engineer-products">${task.parts.map(([id,label])=>`<button type="button" draggable="true" data-spare="${id}" aria-pressed="false"><b class="engineer-part-icon">${window.TrainingEngineerArt?window.TrainingEngineerArt.part(task.kind,label):task.kind==='lamp'?'💡':task.kind==='fan'?'◉':'▰'}</b>${esc(label)}</button>`).join('')}</div><button type="button" class="engineer-submit">Pasang komponen pilihan</button>`;
   if($('.engineer-remove'))$('.engineer-remove').onclick=()=>request('remove',null);
   const select=id=>{if(m.busy)return;m.selected=id;paint();};area.querySelectorAll('[data-spare]').forEach(b=>{b.onclick=()=>select(b.dataset.spare);b.ondragstart=e=>{select(b.dataset.spare);e.dataTransfer.setData('text/plain',b.dataset.spare);};});
   const install=()=>{if(!m.progress.removed){root.querySelector('.engineer-feedback').textContent='Lepas komponen lama terlebih dahulu';return;}if(!m.selected){root.querySelector('.engineer-feedback').textContent='Pilih pengganti terlebih dahulu';return;}request('install',m.selected);};$('.engineer-submit').onclick=install;$('.engineer-bench').ondragover=e=>e.preventDefault();$('.engineer-bench').ondrop=e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(task.parts.some(v=>v[0]===id)){select(id);install();}};
  }
 }
 feedback();paint();
}
return {render};

})();

