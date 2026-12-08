/* SAE Master Production Schedule — dates use calendar days, all plan finishes are exclusive. */
(function () {
'use strict';
const day=86400000;
const dateNum=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)?Date.parse(s)/day:null;
const dateISO=n=>Number.isFinite(n)?new Date(n*day).toISOString().slice(0,10):'';
const short=n=>Number.isFinite(n)?new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(n*day)):'—';
const asOf=()=>dateNum(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jakarta',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(x=>['year','month','day'].includes(x.type)).sort((a,b)=>['year','month','day'].indexOf(a.type)-['year','month','day'].indexOf(b.type)).map(x=>x.value).join('-'));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dur=a=>Math.max(0,Math.min(365,Math.floor(Number(a.days)||0)));
const has=n=>Number.isFinite(n);
const clone=x=>JSON.parse(JSON.stringify(x));
const row=(name,days,kind)=>({name,days,kind,status:kind==='material'?'hold':'plan',start:'',end:'',note:''});
const template=()=>[row('Trafo & induktor',14,'material'),row('Cubicle',14,'material'),row('Modul',0,'material'),row('Material lokal',7,'material'),row('Assembly & wiring',7,'work'),row('Internal testing & QC',7,'work'),row('FAT',1,'work'),row('Packing',1,'work')];
const statuses={material:[['hold','Belum pasti / tertahan'],['released','Release / DP'],['eta','ETA tersedia'],['ready','Ready'],['na','Tidak diperlukan']],work:[['plan','Rencana'],['progress','Sedang proses'],['done','Selesai']]};
const colors={material:'#c68b27',work:'#3477c5',qc:'#8963c4',ready:'#19805b',hold:'#c04f49',delivery:'#bb4141'};
function schedule(po,acts,today=asOf(),mode='asap'){
  const due=dateNum(po.tgl_target_kirim), received=dateNum(po.tgl_po);
  const work=acts.filter(a=>a.kind==='work');
  const total=work.reduce((s,a)=>s+dur(a),0);
  const need=has(due)?due-total:null;
  let bc=need,fc=null,unknown=[],warnings=[],out=[];
  const m=acts.filter(a=>a.kind==='material');
  const readyDates=[];
  for(const a of m){
    const s=dateNum(a.start),e=dateNum(a.end),d=dur(a);
    let f=null,fs=null;
    if(a.status==='na'){}
    else if(a.status==='ready'){f=has(e)?e:today;fs=f;}
    else if(a.status==='eta'&&has(e)){f=e;fs=has(s)?s:e;}
    else if(a.status==='released'&&has(s)&&(d>0||has(e))){f=has(e)?e:s+d;fs=s;}
    else if(a.status==='hold'&&has(s)&&(d>0||has(e))){fs=Math.max(s,today);f=has(e)?e:fs+d;warnings.push(a.name+': release masih rencana');}
    else if(a.status==='hold'&&has(e)){f=e;fs=e;warnings.push(a.name+': ETA belum dikonfirmasi');}
    if(a.status!=='na'){
      if(!has(f))unknown.push(a.name);
      else {
        if(a.status!=='ready'&&f<today){warnings.push(a.name+': ETA lewat, belum ready; perbarui ETA');unknown.push(a.name);f=null;}
        if(has(fs)&&has(f)&&fs>f){warnings.push(a.name+': tanggal selesai sebelum mulai');unknown.push(a.name);f=null;}
        if(has(f))readyDates.push(f);
      }
    }
    out.push({a,bs:has(need)&&a.status!=='na'?need-d:null,be:has(need)&&a.status!=='na'?need:null,fs,fe:f});
  }
  if(has(need)&&has(received)&&need<received)warnings.push('Baseline mulai produksi mendahului PO receive');
 if(has(need)&&need<today&&unknown.length)warnings.push('Batas material ready telah lewat');
 const earliest=Math.max(today,has(received)?received:today,...readyDates);
  fc=unknown.length?null:(mode==='baseline'&&has(need)?Math.max(earliest,need):earliest);
  for(const a of work){
    const d=dur(a),s=dateNum(a.start),e=dateNum(a.end);
    let fs=null,fe=null;
    if(a.status==='done'&&has(e)){fs=has(s)?s:e-d;fe=e;if(fe<fs){warnings.push(a.name+': tanggal tidak valid');fe=null;}}
    else if(a.status==='progress'&&has(s)){fs=s;fe=has(e)?e:s+d;if(fe<today){warnings.push(a.name+': estimasi selesai lewat');fe=today;}if(fe<fs){warnings.push(a.name+': tanggal tidak valid');fe=null;}}
    else if(a.status==='done'||a.status==='progress'){unknown.push(a.name+': tanggal aktual belum diisi');}
    else if(has(fc)){fs=Math.max(fc,has(s)?s:fc);fe=fs+d;if(has(e))fe=Math.max(fe,e);}
    if(has(fe)&&has(fc)&&fs<fc&&a.status!=='plan')warnings.push(a.name+': overlap atau data aktual mendahului kesiapan material');
    out.push({a,bs:bc,be:has(bc)?bc+d:null,fs,fe});
    if(has(bc))bc+=d;
    fc=has(fe)?fe:null;
  }
  // A missing material or actual date must not yield a committed delivery forecast.
  const forecast=unknown.length?null:fc;
  return {due,received,need,total,forecast,unknown,warnings,rows:out,late:has(due)&&has(forecast)?forecast-due:null,today};
}
window.SAEMpsCalc=schedule;
let poList=[],plans={},drafts={},dirty=new Set(),open=new Set(),filter='planned',query='',scale='week',mode='asap',host=null,editable=false,loading=false,notice='',actorId=null;
const active=p=>!['selesai','cancelled','batal','dibatalkan'].includes(String(p.status||'').toLowerCase());
const title=p=>drafts[p.id]?.label||plans[p.id]?.label||[p.project_name,p.customer_name].filter(Boolean).join(' · ')||p.no_project||'Project';
const qty=p=>(p.po_items||[]).filter(x=>x.is_produksi&&!/^(battery|baterai|rak baterai)$/i.test(x.category||'')).reduce((s,x)=>s+(Number(x.qty)||0),0);
const getDraft=p=>drafts[p.id]||(drafts[p.id]=plans[p.id]?clone(plans[p.id]):{po_id:p.id,label:p.project_name||p.customer_name||p.no_project||'',activities:template()});
const selected=()=>poList.filter(p=>(filter==='all'||(filter==='active'?active(p):!!plans[p.id]||dirty.has(p.id)))&&[title(p),p.no_project,p.customer_name,p.project_name,p.no_po].join(' ').toLowerCase().includes(query.toLowerCase())).sort((a,b)=>(a.tgl_target_kirim||'9999').localeCompare(b.tgl_target_kirim||'9999'));
const input=(field,value,type='text',extra='')=>'<input '+(editable?'':'disabled ')+'data-field="'+field+'" type="'+type+'" value="'+esc(value)+'" '+extra+'>';
const fmtRange=(a,b,material=false)=>has(a)&&has(b)?(a===b?short(b):short(a)+' – '+short(material?b:b-1)):'—';
function style(){
if(document.getElementById('sae-mps-css'))return;
const el=document.createElement('style');el.id='sae-mps-css';el.textContent=
'#mpsRoot{font-size:13px} #mpsRoot *{box-sizing:border-box} .mps-tools{display:flex;gap:9px;align-items:center;flex-wrap:wrap;margin:10px 0} .mps-tools input,.mps-tools select,.mps-edit input,.mps-edit select{background:var(--surface,#fff);color:var(--text,#172033);border:1px solid var(--border,#dce2ea);border-radius:5px;padding:6px;min-height:32px;font:inherit} .mps-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:9px;margin:12px 0} .mps-kpi,.mps-box{border:1px solid var(--border,#dce2ea);background:var(--surface,#fff);border-radius:9px;padding:12px} .mps-kpi strong{display:block;font-size:22px;margin-top:4px} .mps-muted{font-size:11px;color:var(--text3,#64748b)} .mps-scroll{overflow:auto;max-width:100%;border:1px solid var(--border,#dce2ea);border-radius:8px} .mps-grid{display:grid;align-items:stretch;width:max-content;min-width:100%} .mps-left{position:sticky;left:0;z-index:2;background:var(--surface,#fff);padding:6px 8px;border-right:1px solid var(--border,#dce2ea);border-bottom:1px solid var(--border,#dce2ea);overflow:hidden} .mps-track{position:relative;min-height:32px;border-bottom:1px solid var(--border,#dce2ea);background-image:repeating-linear-gradient(to right,transparent,transparent calc(var(--tick) - 1px),rgba(128,128,128,.15) calc(var(--tick) - 1px),rgba(128,128,128,.15) var(--tick));overflow:hidden} .mps-bar{position:absolute;border-radius:3px;height:8px;top:5px;opacity:.38;min-width:3px} .mps-bar.forecast{height:10px;top:17px;opacity:1} .mps-marker{position:absolute;top:0;bottom:0;width:1px;background:#c44;z-index:1;pointer-events:none} .mps-tick{position:absolute;top:8px;font-size:10px;padding-left:3px;white-space:nowrap} .mps-project{font-weight:650;background:var(--surface2,#edf2f7)} .mps-edit{margin:14px 0} .mps-edit table{border-collapse:collapse;width:100%;min-width:1080px} .mps-edit th,.mps-edit td{border-bottom:1px solid var(--border,#dce2ea);padding:6px;vertical-align:middle;text-align:left} .mps-edit th{font-size:11px;color:var(--text3,#64748b);white-space:nowrap} .mps-edit input[data-field=name]{width:176px} .mps-edit input[data-field=days]{width:60px} .mps-edit input[data-field=note]{width:180px} .mps-edit input[type=date]{width:126px} .mps-edit select{max-width:160px} .mps-status{font-size:11px;font-weight:650} .mps-bad{color:#c04f49} .mps-good{color:#19805b} .mps-warn{color:#ab771b} .mps-project-head{display:flex;align-items:center;gap:9px;flex-wrap:wrap} .mps-project-head strong{font-size:15px} .mps-project-head .spacer{flex:1} .mps-note{padding:9px;background:var(--surface2,#f4f6fa);border-radius:6px;margin:8px 0} @media print{.mps-tools,.mps-edit,.mps-no-print{display:none!important}.mps-scroll{overflow:visible}.mps-left{position:static}.mps-grid{font-size:9px}}';
document.head.appendChild(el);
}
function stateText(s){if(!has(s.forecast))return ['TBD · '+s.unknown.length+' kendala',has(s.need)&&s.need<=s.today?'mps-bad':'mps-warn'];if(!has(s.due))return ['Target belum ada','mps-warn'];if(s.late>0)return ['Terlambat '+s.late+' hari','mps-bad'];return [s.late===0?'Tanpa buffer':'Buffer '+(-s.late)+' hari',s.late===0?'mps-warn':'mps-good'];}
function bar(x,start,end,color,cls,label,origin,px){
if(!has(start)||!has(end)||end<start)return '';
const left=(start-origin)*px,width=Math.max(4,(end-start)*px);
return '<span class="mps-bar '+cls+'" title="'+esc(label)+'" style="left:'+left+'px;width:'+width+'px;background:'+color+'"></span>';
}
function render(preserve=false){
if(!host||!host.isConnected)return;
const scrolls=Array.from(host.querySelectorAll('.mps-scroll'),e=>[e.scrollLeft,e.scrollTop]);
const list=selected(),today=asOf();
const entries=list.map(p=>({p,d:getDraft(p),s:schedule(p,getDraft(p).activities,today,mode)}));
const dates=[today];for(const {s} of entries){for(const n of [s.received,s.due,s.need,s.forecast,...s.rows.flatMap(r=>[r.bs,r.be,r.fs,r.fe])])if(has(n))dates.push(n);}
let origin=Math.min(...dates);let last=Math.max(...dates)+8;const tick=scale==='day'?1:7;
if(scale==='week')origin-=((origin+3)%7+7)%7;
const px=scale==='day'?22:Math.max(3,56/7), width=Math.max(420,(last-origin)*px);
const ganttStart='<div class="mps-scroll"><div class="mps-grid" style="grid-template-columns:260px '+width+'px;--tick:'+(px*tick)+'px">';
const chartRow=(label,body,cl='')=>'<div class="mps-left '+cl+'">'+label+'</div><div class="mps-track '+cl+'">'+body+'<span class="mps-marker" title="Hari ini" style="left:'+((today-origin)*px)+'px"></span></div>';
let ticks='';for(let n=origin;n<=last;n+=tick){ticks+='<span class="mps-tick" style="left:'+((n-origin)*px)+'px">'+esc(short(n))+'</span>';}
let gantt=ganttStart+chartRow('<b>Project / aktivitas</b>',ticks,'mps-project');
for(const {p,d,s} of entries){
 const st=stateText(s),isOpen=open.has(p.id);
 const mark=(n,color,label)=>has(n)?'<span title="'+esc(label)+'" style="position:absolute;left:'+((n-origin)*px-3)+'px;top:11px;width:8px;height:8px;transform:rotate(45deg);background:'+color+'"></span>':'';
 gantt+=chartRow('<button class="btn btn-ghost btn-sm" data-act="toggle" data-id="'+p.id+'">'+(isOpen?'▾':'▸')+'</button> '+esc(title(p))+' <span class="mps-muted">('+qty(p)+')</span>',bar(null,s.need,s.due,colors.work,'','Baseline '+fmtRange(s.need,s.due),origin,px)+bar(null,s.rows.find(r=>r.a.kind==='work')?.fs,s.forecast,colors.work,'forecast','Forecast',origin,px)+mark(s.received,'#64748b','PO receive '+short(s.received))+mark(s.due,colors.delivery,'Target '+short(s.due))+mark(s.forecast,colors.ready,'Forecast '+short(s.forecast)),'mps-project');
 if(isOpen)for(const r of s.rows){
 const c=r.a.kind==='material'?(r.a.status==='ready'?colors.ready:r.a.status==='hold'?colors.hold:colors.material):/qc|testing|fat/i.test(r.a.name)?colors.qc:colors.work;
 gantt+=chartRow('<span style="padding-left:18px">'+esc(r.a.name)+'</span> <span class="mps-muted">'+esc(r.a.kind==='material'?(statuses.material.find(x=>x[0]===r.a.status)?.[1]||''):'')+'</span>',bar(null,r.bs,r.be,c,'','Plan '+fmtRange(r.bs,r.be,r.a.kind==='material'),origin,px)+bar(null,r.fs,r.fe,c,'forecast','Forecast '+fmtRange(r.fs,r.fe,r.a.kind==='material'),origin,px));
 }
}
gantt+='</div></div>';
const selectOpts=(opts,value)=>opts.map(([v,l])=>'<option value="'+esc(v)+'" '+(v===value?'selected':'')+'>'+esc(l)+'</option>').join('');
const editors=entries.filter(x=>open.has(x.p.id)).map(({p,d,s})=>{
const st=stateText(s);
const rows=d.activities.map((a,i)=>{
const r=s.rows.find(x=>x.a===a),isM=a.kind==='material';
return '<tr data-id="'+p.id+'" data-i="'+i+'"><td>'+input('name',a.name)+'</td><td><select data-field="kind" '+(editable?'':'disabled')+'>'+selectOpts([['material','Material paralel'],['work','Proses berurutan']],a.kind)+'</select></td><td>'+input('days',a.days,'number','min="0" max="365" step="1"')+'</td><td><select data-field="status" '+(editable?'':'disabled')+'>'+selectOpts(statuses[a.kind],a.status)+'</select></td><td>'+input('start',a.start,'date')+'</td><td>'+input('end',a.end,'date')+'</td><td>'+esc(fmtRange(r?.bs,r?.be,isM))+'</td><td>'+esc(fmtRange(r?.fs,r?.fe,isM))+'</td><td>'+input('note',a.note)+'</td><td>'+(editable?'<button class="btn btn-ghost btn-sm" data-act="up" title="Pindah ke atas" '+(i===0?'disabled':'')+'>↑</button> <button class="btn btn-ghost btn-sm" data-act="down" title="Pindah ke bawah" '+(i===d.activities.length-1?'disabled':'')+'>↓</button> <button class="btn btn-ghost btn-sm" data-act="remove" title="Hapus aktivitas">×</button>':'')+'</td></tr>';
}).join('');
return '<section class="mps-box mps-edit" data-id="'+p.id+'"><div class="mps-project-head"><strong>'+esc(title(p))+'</strong><span class="mps-muted">'+esc(p.no_project||'')+' · '+qty(p)+' panel</span><span class="spacer"></span><span class="mps-status '+st[1]+'">'+esc(st[0])+'</span>'+(editable?'<button class="btn btn-primary btn-sm" data-act="save" data-id="'+p.id+'" '+(!dirty.has(p.id)&&plans[p.id]?'disabled':'')+'>Simpan '+(dirty.has(p.id)?'*':'')+'</button>':'')+'</div><div class="mps-tools"><span>PO receive: <b>'+esc(p.tgl_po||'TBD')+'</b></span><span>Delivery: <b>'+esc(p.tgl_target_kirim||'TBD')+'</b></span><span>Material required: <b>'+esc(dateISO(s.need)||'TBD')+'</b></span><span>Forecast: <b>'+esc(dateISO(s.forecast)||'TBD')+'</b></span></div><div class="mps-tools"><label>Nama tampilan '+input('label',d.label)+'</label></div><div class="mps-scroll"><table><thead><tr><th>Aktivitas</th><th>Tipe</th><th>Hari</th><th>Status</th><th>Release / mulai</th><th>ETA / selesai</th><th>Baseline</th><th>Forecast</th><th>Catatan</th><th>Aksi</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+(editable?'<div class="mps-tools"><button class="btn btn-ghost btn-sm" data-act="add-material" data-id="'+p.id+'">+ Material</button><button class="btn btn-ghost btn-sm" data-act="add-work" data-id="'+p.id+'">+ Aktivitas produksi</button></div>':'')+(s.unknown.length?'<div class="mps-note mps-warn">Forecast belum lengkap: '+esc(s.unknown.join(', '))+'</div>':'')+(s.warnings.length?'<div class="mps-note mps-warn">'+esc(s.warnings.join(' · '))+'</div>':'')+'</section>';
}).join('');
const html='<div id="mpsDash"><div class="mps-tools"><select id="mpsFilter">'+selectOpts([['planned','Project MPS tersimpan'],['active','Seluruh PO aktif'],['all','Semua PO sistem']],filter)+'</select><input id="mpsQuery" placeholder="Cari project / PO" value="'+esc(query)+'"><select id="mpsScale">'+selectOpts([['week','Mingguan'],['day','Harian']],scale)+'</select><select id="mpsMode">'+selectOpts([['asap','Forecast: mulai secepatnya'],['baseline','Forecast: mengikuti baseline']],mode)+'</select><button class="btn btn-ghost btn-sm" data-act="expand">Buka semua</button><button class="btn btn-ghost btn-sm" data-act="collapse">Tutup semua</button><button class="btn btn-ghost btn-sm" data-act="refresh">Refresh PO</button><button class="btn btn-ghost btn-sm" data-act="print">Cetak</button></div>'+
'<div class="mps-kpis">'+[['Project',entries.length],['Panel',entries.reduce((n,x)=>n+qty(x.p),0)],['Forecast belum pasti',entries.filter(x=>!has(x.s.forecast)).length],['Forecast terlambat',entries.filter(x=>x.s.late>0).length]].map(x=>'<div class="mps-kpi"><span class="mps-muted">'+x[0]+'</span><strong>'+x[1]+'</strong></div>').join('')+'</div>'+
'<div class="mps-note">PO receive & target delivery mengikuti data PO sistem (tidak diubah oleh MPS). Hari kalender, tanpa buffer transportasi/libur/kapasitas. Material paralel; aktivitas produksi berurutan. Batang tipis = baseline; batang tebal = forecast. Berlian abu-abu = PO receive, merah = target, hijau = forecast; garis merah = hari ini. '+(editable?'Edit lalu Simpan per project.':'Akses baca saja.')+'</div>'+
(notice?'<div class="mps-note">'+esc(notice)+'</div>':'')+
'<div class="mps-scroll" style="margin-bottom:12px"><table style="border-collapse:collapse;width:100%;min-width:760px"><thead><tr style="text-align:left"><th style="padding:9px">Project</th><th>PO receive</th><th>Qty</th><th>Material required</th><th>Target delivery</th><th>Forecast delivery</th><th>Risiko</th></tr></thead><tbody>'+
entries.map(({p,s})=>{const st=stateText(s);return '<tr><td style="padding:8px;border-top:1px solid var(--border)"><button class="btn btn-ghost btn-sm" data-act="toggle" data-id="'+p.id+'">'+(open.has(p.id)?'▾':'▸')+' '+esc(title(p))+'</button><div class="mps-muted">'+esc(p.no_project||'')+' · '+esc(p.status||'')+(plans[p.id]?'':' · Belum ada MPS')+(dirty.has(p.id)?' · Belum disimpan':'')+'</div></td><td>'+esc(p.tgl_po||'TBD')+'</td><td>'+qty(p)+'</td><td>'+esc(dateISO(s.need)||'TBD')+'</td><td>'+esc(p.tgl_target_kirim||'TBD')+'</td><td>'+esc(dateISO(s.forecast)||'TBD')+'</td><td class="'+st[1]+'">'+esc(st[0])+'</td></tr>';}).join('')+'</tbody></table></div>'+
gantt+'<div class="mps-muted" style="margin:10px 0">Klik project untuk membuka editor. Tanggal release material yang masih tertahan merupakan skenario; ETA/selesai bisa diisi langsung. Status Ready tanpa tanggal berarti diketahui tersedia hari ini. Tanggal selesai aktivitas produksi adalah batas akhir eksklusif (mulai aktivitas berikutnya).</div></div><div id="mpsEditors">'+editors+
(!entries.length?'<div class="mps-note">Tidak ada project pada filter ini. Pilih Seluruh PO aktif untuk mulai menyusun MPS.</div>':'')+'</div>';
if(preserve&&host.querySelector('#mpsEditors')){
  const temp=document.createElement('div');temp.innerHTML=html;
  host.querySelector('#mpsDash').innerHTML=temp.querySelector('#mpsDash').innerHTML;
  const old=host.querySelectorAll('#mpsEditors .mps-edit'),fresh=temp.querySelectorAll('#mpsEditors .mps-edit');
  if(old.length!==fresh.length){host.innerHTML=html;}else{
    old.forEach((box,i)=>{const next=fresh[i];
      const head=box.querySelector('.mps-project-head'),nh=next.querySelector('.mps-project-head');head.querySelector('strong').textContent=nh.querySelector('strong').textContent;const badge=head.querySelector('.mps-status'),nb=nh.querySelector('.mps-status');badge.className=nb.className;badge.textContent=nb.textContent;const saveBtn=head.querySelector('[data-act=save]'),nextBtn=nh.querySelector('[data-act=save]');if(saveBtn&&nextBtn){saveBtn.disabled=nextBtn.disabled;saveBtn.textContent=nextBtn.textContent;}
      box.querySelector('.mps-tools').innerHTML=next.querySelector('.mps-tools').innerHTML;
      const a=box.querySelectorAll('tbody tr'),b=next.querySelectorAll('tbody tr');
      a.forEach((tr,j)=>{if(b[j]){tr.cells[6].innerHTML=b[j].cells[6].innerHTML;tr.cells[7].innerHTML=b[j].cells[7].innerHTML;}});
      box.querySelectorAll('.mps-note').forEach(e=>e.remove());next.querySelectorAll('.mps-note').forEach(e=>box.appendChild(e.cloneNode(true)));
    });
  }
}else host.innerHTML=html;
Array.from(host.querySelectorAll('.mps-scroll')).forEach((e,i)=>{if(scrolls[i]){e.scrollLeft=scrolls[i][0];e.scrollTop=scrolls[i][1];}});
}
async function load(){
 if(loading)return;loading=true;
 if(host)host.innerHTML='<div style="padding:24px">Memuat PO dan MPS...</div>';
 try{
 const [a,b]=await Promise.all([sb.from('purchase_orders').select('id,no_project,no_po,customer_name,project_name,tgl_po,tgl_target_kirim,status,po_items(category,model_name,spec_summary,qty,is_produksi)').order('tgl_po',{ascending:false}),sb.from('mps_plans').select('po_id,label,activities,updated_at')]);
 if(a.error||b.error)throw a.error||b.error;
 poList=a.data||[];plans=Object.fromEntries((b.data||[]).map(p=>[p.po_id,p]));drafts={};dirty.clear();notice='';render();
 }catch(e){if(host?.isConnected)host.innerHTML='<div class="mps-note mps-bad">Gagal memuat: '+esc(e.message||e)+'</div><button class="btn btn-ghost" data-act="refresh">Coba lagi</button>';}finally{loading=false;}
}
async function save(id){
 if(!editable)return;
 const d=drafts[id];if(!d)return;
 if(!d.activities.length||d.activities.some(a=>!String(a.name||'').trim()||!Number.isInteger(Number(a.days))||Number(a.days)<0||Number(a.days)>365)){notice='Nama aktivitas wajib diisi, durasi 0–365 hari, minimal satu aktivitas.';render();return;}
 const snapshot=clone(d),updated_at=new Date().toISOString();
 try{
 let req=plans[id]?sb.from('mps_plans').update({label:snapshot.label,activities:snapshot.activities,updated_at}).eq('po_id',id).eq('updated_at',plans[id].updated_at).select():sb.from('mps_plans').insert({po_id:id,label:snapshot.label,activities:snapshot.activities,updated_at}).select();
 const {data,error}=await req;if(error)throw error;
 if(!data?.length)throw Error('Data berubah oleh pengguna lain. Salin catatan Anda sebelum refresh, lalu ulangi.');
 plans[id]=data[0];if(JSON.stringify(drafts[id])===JSON.stringify(snapshot)){drafts[id]=clone(data[0]);dirty.delete(id);}
 notice='MPS '+snapshot.label+' tersimpan di database.';render();
 }catch(e){notice='Gagal simpan: '+(e.message||e);render();}
}
function onChange(ev){
 const el=ev.target;
 if(el.id==='mpsFilter'){filter=el.value;render();return;}
 if(el.id==='mpsQuery'){query=el.value;render();return;}
 if(el.id==='mpsScale'){scale=el.value;render();return;}
 if(el.id==='mpsMode'){mode=el.value;render();return;}
 if(!editable||!el.dataset.field)return;
 const id=el.closest('[data-id]')?.dataset.id, d=drafts[id];if(!d)return;
 const field=el.dataset.field;
 if(field==='label')d.label=el.value;
 else{
 const tr=el.closest('tr[data-i]');const a=d.activities[Number(tr?.dataset.i)];if(!a)return;
 a[field]=field==='days'?Math.max(0,Math.min(365,Math.floor(Number(el.value)||0))):el.value;
 if(field==='kind'){a.status=a.kind==='material'?'hold':'plan';a.start='';a.end='';}
 }
 dirty.add(id);
 // Update calculated cells and timeline without replacing editable inputs on blur.
 render(field!=='kind');
}
function onClick(ev){
 const btn=ev.target.closest('[data-act]');if(!btn||btn.disabled)return;
 const act=btn.dataset.act,id=btn.dataset.id||btn.closest('[data-id]')?.dataset.id;
 if(act==='toggle'){open.has(id)?open.delete(id):open.add(id);render();return;}
 if(act==='expand'){selected().forEach(p=>open.add(p.id));render();return;}
 if(act==='collapse'){open.clear();render();return;}
 if(act==='refresh'){if(dirty.size&&!confirm('Perubahan belum disimpan. Refresh dan buang perubahan?'))return;load();return;}
 if(act==='print'){window.print();return;}
 if(!editable)return;
 if(act==='save'){save(id);return;}
 const d=drafts[id];if(!d)return;
 if(act==='add-material'||act==='add-work'){if(d.activities.length>=80){notice='Maksimum 80 aktivitas per project.';render();return;}d.activities.push(row(act==='add-material'?'Material baru':'Aktivitas baru',act==='add-material'?7:1,act==='add-material'?'material':'work'));}
 else {const i=Number(btn.closest('tr[data-i]')?.dataset.i);if(!Number.isInteger(i))return;
 if(act==='remove'){if(!confirm('Hapus aktivitas '+d.activities[i].name+'?'))return;d.activities.splice(i,1);}
 else if(act==='up'&&i>0){[d.activities[i-1],d.activities[i]]=[d.activities[i],d.activities[i-1]];}
 else if(act==='down'&&i<d.activities.length-1){[d.activities[i+1],d.activities[i]]=[d.activities[i],d.activities[i+1]];}
 else return;}
 dirty.add(id);render();
}
window.renderMPSModule=function(){
 const main=document.getElementById('mainContent');
 if(!currentUser||!can('po_view')){main.textContent='Akses MPS tidak tersedia.';return;}
 if(actorId!==currentUser.id){actorId=currentUser.id;poList=[];plans={};drafts={};dirty.clear();open.clear();filter='planned';query='';notice='';}
 editable=['owner','admin','direktur'].includes(currentUser.role);
 style();
 main.innerHTML='<div class="topbar"><button class="btn btn-ghost btn-sm icon-only" onclick="openSidebar()">☰</button><div><div class="page-title">Master Production Schedule</div><div class="page-sub">Production & Material Planning · SAE</div></div></div><div class="page-body" id="mpsRoot"></div>';
 host=document.getElementById('mpsRoot');host.addEventListener('change',onChange);host.addEventListener('click',onClick);
 if(dirty.size){render();}else{load();}
};
})();