/* SAE MPS v2 — calendar boundaries, separate plan/forecast/actual, explicit dependency DAG. */
(function(){
'use strict';
const DAY=86400000, has=Number.isFinite;
const dn=s=>typeof s==='string'&&/^\d{4}-\d\d-\d\d$/.test(s)?Date.parse(s)/DAY:null;
const iso=n=>has(n)?new Date(n*DAY).toISOString().slice(0,10):'';
const nowDay=()=>dn(new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date()));
const fmt=n=>has(n)?new Intl.DateTimeFormat('id-ID',{day:'numeric',month:'short',year:'2-digit',timeZone:'UTC'}).format(new Date(n*DAY)):'TBD';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const cp=x=>JSON.parse(JSON.stringify(x));
const uid=()=>crypto.randomUUID();
const defaultTemplate=[['trafo','Trafo & induktor','material',14],['cubicle','Cubicle','material',14],['modul','Modul','material',0],['lokal','Material lokal','material',7],['assembly','Assembly & wiring','work',7],['qc','Internal testing & QC','work',7],['fat','FAT','work',1],['punchlist','Punchlist','work',7],['packing','Packing','work',1]].map(([key,name,kind,days])=>({key,name,kind,days}));
const defaults={calendar:'calendar',holidays:[],template:defaultTemplate};
const statusMap={material:[['no_pk','Belum PK'],['approval','Menunggu Approval'],['no_po','Belum PO'],['payment','Menunggu Pembayaran'],['procurement','Proses Pengadaan'],['shipping','Dalam Pengiriman'],['ready','Ready'],['unconfirmed','Belum Konfirmasi'],['na','N/A']],work:[['plan','Not Started'],['progress','In Progress'],['hold','On Hold'],['done','Completed'],['na','N/A']]};
const label=a=>statusMap[a.kind]?.find(x=>x[0]===a.status)?.[1]||a.status;
const tone=a=>a.status==='na'?'muted':['done','ready'].includes(a.status)?'good':['shipping','progress'].includes(a.status)?'blue':['procurement','unconfirmed'].includes(a.status)?'warn':['payment','approval','no_po','hold'].includes(a.status)?'bad':'muted';
const nday=n=>Math.max(0,Math.min(365,Math.floor(Number(n)||0)));
const cfg=(g,p={})=>({calendar:p.calendar&&p.calendar!=='inherit'?p.calendar:g.calendar,holidays:Array.isArray(g.holidays)?g.holidays:[]});
function calendar(c){
 const holidays=new Set((c.holidays||[]).map(dn).filter(has));
 const working=n=>c.calendar!=='workday'||(![0,6].includes(new Date(n*DAY).getUTCDay())&&!holidays.has(n));
 const next=n=>{if(!has(n))return null;while(!working(n))n++;return n;};
 const add=(n,k)=>{if(!has(n))return null;if(!k)return n;let d=n;if(k>0){d=next(d);while(k--){d++;d=next(d);}return d;}while(k<0){d--;if(working(d))k++;}return d;};
 return {next,add};
}
function duration(a,g){if(a.status==='na')return 0;const std=g.template?.find(t=>t.key===a.stdKey);return nday(a.override===true||!std?a.days:std.days);}
function makeAct(t){return {id:uid(),stdKey:t.key||null,name:t.name,kind:t.kind,days:nday(t.days),status:t.kind==='material'?'unconfirmed':'plan',vendor:'',forecastStart:'',forecastEnd:'',actualStart:'',actualEnd:'',knownReady:'',pic:'',note:'',deps:null,override:!t.key};}
function newPlanActivities(template){const activities=template.map(makeAct),by=Object.fromEntries(template.map((t,i)=>[t.key,activities[i].id]));template.forEach((t,i)=>{if(Array.isArray(t.deps))activities[i].deps=t.deps.filter(k=>by[k]&&k!==t.key).map(k=>by[k]);});return activities;}
function normalize(a,i){const m=a.kind==='material',s=a.status;let st=s;
 if(m&&['hold','eta','released'].includes(s))st=s==='released'?'procurement':/belum pk/i.test(a.note)?'no_pk':/belum dp|belum pencairan/i.test(a.note)?'payment':'unconfirmed';
 return {...a,id:a.id||'legacy-'+i,status:st,forecastStart:a.forecastStart??(['released','progress','done','ready'].includes(s)?'':a.start||''),forecastEnd:a.forecastEnd??(['done','ready'].includes(s)?'':a.end||''),actualStart:a.actualStart??(['released','progress','done'].includes(s)?a.start||'':''),actualEnd:a.actualEnd??(s==='done'?a.end||'':''),knownReady:a.knownReady??(s==='ready'?a.end||'':''),deps:Array.isArray(a.deps)?a.deps:null,override:a.override??!a.stdKey};
}
function dependencies(acts){
 const ids=new Set(acts.map(a=>a.id)), mats=acts.filter(a=>a.kind==='material').map(a=>a.id);let prev=null;const map={};
 for(const a of acts){map[a.id]=Array.isArray(a.deps)?[...new Set(a.deps.filter(x=>ids.has(x)&&x!==a.id))]:a.kind==='material'?[]:prev?[prev]:mats.slice();if(a.kind==='work')prev=a.id;}
 return map;
}
function calculate(po,plan,g=defaults,today=nowDay(),mode='asap'){
 const acts=plan.activities||[], deps=dependencies(acts), by=Object.fromEntries(acts.map(a=>[a.id,a])), cal=calendar(cfg(g,plan.settings)), due=dn(po.tgl_target_kirim),received=dn(po.tgl_po), delivered=dn(po.tgl_kirim_aktual), warnings=[],unknown=[], order=[],seen=new Set(),stack=new Set();
 let cyclic=false;
 function visit(id){if(stack.has(id)){cyclic=true;return;}if(seen.has(id))return;stack.add(id);for(const d of deps[id]||[])visit(d);stack.delete(id);seen.add(id);order.push(id);}
 acts.forEach(a=>visit(a.id));
 const rows=Object.fromEntries(acts.map(a=>[a.id,{a,bs:null,be:null,fs:null,fe:null,as:null,ae:null,days:duration(a,g),deps:deps[a.id]}]));
 if(cyclic)return {rows:acts.map(a=>rows[a.id]),due,received,delivered,forecast:null,need:null,unknown:['Dependency melingkar'],warnings:['Perbaiki dependency agar tidak membentuk siklus.'],late:null,cyclic:true,today,atRisk:true};
 const succ=Object.fromEntries(acts.map(a=>[a.id,[]]));for(const a of acts)for(const d of deps[a.id])succ[d].push(a.id);
 for(const id of order.slice().reverse()){
   const r=rows[id],end=succ[id].length?Math.min(...succ[id].map(x=>rows[x].bs??Infinity)):due;
   r.be=has(end)?end:null;r.bs=has(r.be)?cal.add(r.be,-r.days):null;
 }
 const dyn=Object.fromEntries(acts.map(a=>[a.id,{start:iso(rows[a.id].bs),end:iso(rows[a.id].be),name:a.name,kind:a.kind}]));
 if(plan.baseline?.rows){for(const a of acts){const r=rows[a.id],b=plan.baseline.rows[a.id];r.bs=b?dn(b.start):null;r.be=b?dn(b.end):null;}}
 let atRisk=false;
 for(const id of order){
   const r=rows[id],a=r.a, f0=dn(a.forecastStart),f1=dn(a.forecastEnd),a0=dn(a.actualStart),a1=dn(a.actualEnd), prereq=deps[id].map(d=>rows[d].fe), blocked=prereq.some(n=>!has(n)), gate=blocked?null:Math.max(has(received)?received:today,...prereq);
   const finished=['ready','done'].includes(a.status);
   r.as=has(a0)&&a0<=today?a0:null;r.ae=has(a1)&&a1<=today?a1:null;
   if(has(a0)&&a0>today||has(a1)&&a1>today){warnings.push(a.name+': tanggal aktual di masa depan');r.as=null;r.ae=null;unknown.push(a.name);continue;}
   if(has(a0)&&has(a1)&&a1<a0){warnings.push(a.name+': aktual selesai sebelum mulai');unknown.push(a.name);continue;}
   if(a.status==='na'){r.fs=has(gate)?gate:null;r.fe=r.fs;continue;}
   if(finished){
     if(a.kind==='material'){r.fe=has(a1)?a1:dn(a.knownReady)??today;r.fs=has(a0)?a0:r.fe;}
     else if(has(a1)){r.fe=a1;r.fs=has(a0)?a0:null;}
     else{unknown.push(a.name+': aktual selesai belum diisi');}
     if(blocked||has(gate)&&has(r.fs)&&r.fs<gate)warnings.push(a.name+': aktual mendahului dependency atau dependency belum terverifikasi');
     continue;
   }
   if(has(a1)){warnings.push(a.name+': tanggal selesai aktual diisi tetapi status belum selesai');}
   if(blocked){unknown.push(a.name+': menunggu dependency');continue;}
   if(a.kind==='material'){
     let start=has(a0)?a0:has(f0)?Math.max(today,gate,f0):null;
     if(has(start)&&!has(a0))start=cal.next(start);
     r.fs=has(start)?start:has(f1)?f1:null;
     if(has(f1)){r.fe=f1;if(!has(a0)&&has(f0)&&r.fe<start){r.fe=null;warnings.push(a.name+': ETA lebih awal dari release');}}
     else if(has(start)&&r.days>0){r.fe=cal.add(start,r.days);}
     if(has(r.fe)&&(r.fe<today||has(start)&&r.fe<start)){r.fe=null;warnings.push(a.name+': ETA sudah lewat / tidak valid, perlu diperbarui');}
     if(!has(r.fe))unknown.push(a.name+': ETA belum pasti');
     if(has(r.fe)&&!['procurement','shipping'].includes(a.status))warnings.push(a.name+': forecast masih asumsi release/ETA');
   }else{
     if(a.status==='hold'&&!has(f0)&&!has(f1)){unknown.push(a.name+': On Hold tanpa estimasi lanjut');continue;}
     if(a.status==='progress'&&!has(a0)){unknown.push(a.name+': aktual mulai belum diisi');continue;}
     let start=has(a0)?a0:cal.next(Math.max(today,gate,has(f0)?f0:today,mode==='baseline'&&has(r.bs)?r.bs:today));
     r.fs=start;r.fe=has(f1)?Math.max(f1,has(a0)?start:cal.add(start,r.days)):cal.add(start,r.days);
     if(r.fe<today){r.fe=null;warnings.push(a.name+': forecast selesai lewat; perbarui estimasi');unknown.push(a.name);}
     if(has(a0)&&a0<gate)warnings.push(a.name+': aktual mulai mendahului dependency');
     if(has(f1)&&has(r.fe)&&r.fe!==f1)warnings.push(a.name+': estimasi selesai manual tidak memenuhi dependency/durasi');
   }
   if(has(r.bs)&&r.bs<today&&(!has(r.as)&&(!has(r.fs)||r.fs>r.bs)))atRisk=true;
   if(has(r.be)&&has(r.fe)&&r.fe>r.be)atRisk=true;
 }
 const active=acts.filter(a=>a.status!=='na'), work=active.filter(a=>a.kind==='work');
 const need=work.length?Math.min(...work.map(a=>rows[a.id].bs??Infinity)):null;
 const forecast=delivered??(!active.length||active.some(a=>!has(rows[a.id].fe))||unknown.length?null:Math.max(...active.map(a=>rows[a.id].fe)));
 if(has(due)&&today>due&&!has(delivered))atRisk=true;
 if(has(need)&&has(received)&&need<received)warnings.push('Baseline mulai produksi sebelum tanggal PO receive');
 const old=Object.entries(plan.baseline?.rows||{}).filter(([id])=>!by[id]).map(([id,b])=>({a:{id,name:b.name+' (baseline lama)',kind:b.kind,status:'na'},bs:dn(b.start),be:dn(b.end),fs:null,fe:null,as:null,ae:null,days:0,deps:[],removed:true}));
 return {rows:[...acts.map(a=>rows[a.id]),...old],dynamic:dyn,due,received,delivered,forecast,need:has(need)?need:null,unknown:[...new Set(unknown)],warnings:[...new Set(warnings)],late:has(due)&&has(forecast)?forecast-due:null,today,atRisk,cyclic:false};
}
window.SAEMpsV2={calculate,dependencies,defaults,calendar};
let pos=[],plans={},drafts={},people=[],global=cp(defaults),globalRow=null,globalDirty=false,dirty=new Set(),expanded=new Set(),tab='schedule',filter='planned',search='',scale='week',mode='asap',host=null,actor=null,editable=false,notice='',busy=false;
const get=p=>drafts[p.id]||(drafts[p.id]=plans[p.id]?{...cp(plans[p.id]),activities:plans[p.id].activities.map(normalize)}:{po_id:p.id,label:p.project_name||p.customer_name||p.no_project,activities:newPlanActivities(global.template),settings:{},baseline:null,baseline_history:[]});
const name=p=>get(p).label||p.no_project;
const qty=p=>(p.po_items||[]).filter(i=>i.is_produksi&&!/^(battery|baterai|rak baterai)$/i.test(i.category||'')).reduce((s,i)=>s+(Number(i.qty)||0),0);
const selected=()=>pos.filter(p=>(filter==='all'||filter==='planned'&&(plans[p.id]||dirty.has(p.id))||filter==='active'&&!/^(selesai|batal|dibatalkan|cancelled)$/i.test(p.status||''))&&[p.no_project,p.no_po,p.project_name,p.customer_name,name(p)].join(' ').toLowerCase().includes(search.toLowerCase())).sort((a,b)=>(a.tgl_target_kirim||'9999').localeCompare(b.tgl_target_kirim||'9999'));
const entries=()=>selected().map(p=>({p,d:get(p),s:calculate(p,get(p),global,nowDay(),mode)}));
const risk=s=>has(s.delivered)?['Delivered','good']:has(s.late)&&s.late>0?['Delayed Forecast +'+s.late+' hari','bad']:s.atRisk?['At Risk'+(!has(s.forecast)?' · TBD':''),'warn']:!has(s.forecast)||!has(s.due)?['TBD','muted']:s.late===0?['No Buffer','warn']:['On Track · '+(-s.late)+' hari','good'];
const opts=(arr,v)=>arr.map(([k,l])=>'<option value="'+esc(k)+'"'+(String(v??'')===String(k)?' selected':'')+'>'+esc(l)+'</option>').join('');
const btn=(act,t,extra='')=>'<button type="button" class="btn btn-ghost btn-sm" data-act="'+act+'" '+extra+'>'+esc(t)+'</button>';
const input=(f,v,type='text',extra='')=>'<input data-f="'+esc(f)+'" type="'+type+'" value="'+esc(v)+'" '+extra+(editable?'':' disabled')+'>';
const select=(f,arr,v)=>'<select data-f="'+f+'" '+(editable?'':'disabled')+'>'+opts(arr,v)+'</select>';
const range=(s,e)=>has(s)&&has(e)?fmt(s)+(s===e?'':' – '+fmt(e)):has(e)?fmt(e):'—';
const actrange=r=>has(r.as)||has(r.ae)?range(r.as,r.ae??nowDay())+(has(r.ae)?'':' (berjalan)'):'—';
const person=id=>people.find(p=>p.id===id)?.full_name||'—';
function css(){if(document.getElementById('mps2css'))return;const s=document.createElement('style');s.id='mps2css';s.textContent='.mps2{font-size:13px}.mps2 *{box-sizing:border-box}.mps2 .toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:10px 0}.mps2 .sheet{border:1px solid var(--border,#d7dee8);border-radius:9px;background:var(--surface,#fff);margin:10px 0;padding:12px}.mps2 .scroll{overflow:auto;max-width:100%;border:1px solid var(--border,#d7dee8);border-radius:6px}.mps2 table{border-collapse:collapse;min-width:100%;font-size:12px}.mps2 th,.mps2 td{padding:7px 8px;text-align:left;vertical-align:top;border-bottom:1px solid var(--border,#d7dee8)}.mps2 th{white-space:nowrap;font-size:11px;background:var(--surface2,#f4f6fa)}.mps2 input,.mps2 select{font:inherit;border:1px solid var(--border,#d7dee8);border-radius:5px;background:var(--surface,#fff);color:var(--text,#172033);padding:6px;max-width:100%;min-height:30px}.mps2 input[type=date]{width:125px}.mps2 input[type=number]{width:68px}.mps2 .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:9px}.mps2 .cards strong{display:block;font-size:23px}.mps2 .muted{color:var(--text3,#687386)}.mps2 .good{color:#19805b}.mps2 .bad{color:#c04f49}.mps2 .warn{color:#b07918}.mps2 .blue{color:#3477c5}.mps2 .small{font-size:11px}.mps2 .tabs button.active{font-weight:700;border-bottom:2px solid #397acb}.mps2 .editrow{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:10px;align-items:start}.mps2 .editrow label{display:flex;flex-direction:column;gap:4px;font-size:11px;color:var(--text3,#687386)}.mps2 .editrow label input,.mps2 .editrow label select{width:100%}.mps2 .activity{border:1px solid var(--border,#d7dee8);padding:10px;border-radius:6px;margin:8px 0}.mps2 .activity summary{cursor:pointer;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.mps2 .activity summary strong{font-size:13px}.mps2 .activity summary span:last-child{margin-left:auto}.mps2 .note{background:var(--surface2,#f4f6fa);padding:9px;border-radius:5px;margin:9px 0}.mps2 .gantt svg{display:block;min-width:780px}.mps2 .dep-list{display:flex;gap:7px;flex-wrap:wrap}.mps2 .dep-list label{display:inline-flex;flex-direction:row;align-items:center}.mps2 .dep-list input{min-height:0;width:auto}.mps2 .spacer{flex:1}';document.head.appendChild(s);}
function gantt(es,print=false,all=false){
 const lines=[];const today=nowDay();let values=[today];
 for(const {p,s} of es){
   const rr=s.rows.filter(r=>!r.removed&&r.a.kind==='work');const arr=rr.flatMap(r=>[r.bs,r.be,r.fs,r.fe,r.as,r.ae]).filter(has);
   lines.push({name:name(p)+' · '+qty(p)+' panel',status:risk(s)[0],header:true,bs:s.need,be:s.due,fs:rr.find(r=>has(r.fs))?.fs,fe:s.forecast,as:rr.find(r=>has(r.as))?.as,ae:s.delivered,received:s.received,due:s.due,forecast:s.forecast});
   values.push(...arr,...[s.received,s.due,s.forecast].filter(has));
   if(all||expanded.has(p.id))for(const r of s.rows){lines.push({...r,name:r.a.name,status:label(r.a),header:false});values.push(...[r.bs,r.be,r.fs,r.fe,r.as,r.ae].filter(has));}
 }
 let start=Math.min(...values),end=Math.max(...values)+3;let interval=scale==='day'&&!print?1:7;if(end-start>370&&interval===1)interval=7;if(end-start>740)interval=28;
 if(interval>=7)start-=((start+3)%7+7)%7;
 const left=print?260:285, px=print?Math.min(10,Math.max(.8,900/Math.max(1,end-start))):interval===1?24:8;
 const w=left+Math.max(450,(end-start)*px), h=38+lines.length*(print?26:36),rh=print?26:36,x=n=>left+(n-start)*px;
 const txt=(t,x,y,size=10,color='currentColor',extra='')=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'" '+extra+'>'+esc(t)+'</text>';
 let out='<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'" style="font-family:Arial,sans-serif'+(print?';color:#172033;width:100%;height:auto':'')+'">';
 out+=txt('PROJECT / AKTIVITAS',7,20,11,'currentColor','font-weight="bold"');
 for(let n=start;n<=end;n+=interval){out+='<line x1="'+x(n)+'" x2="'+x(n)+'" y1="23" y2="'+h+'" stroke="#aab5c0" stroke-opacity=".35"/>'+txt(fmt(n),x(n)+2,18,print?9:10);}
 const bar=(a,b,y,c)=>has(a)&&has(b)&&b>=a?'<rect x="'+x(a)+'" y="'+y+'" width="'+Math.max(3,(b-a)*px)+'" height="'+(print?4:7)+'" rx="1.5" fill="'+c+'"><title>'+esc(range(a,b))+'</title></rect>':'';
 const mark=(n,y,c)=>has(n)?'<rect x="'+(x(n)-3)+'" y="'+(y-3)+'" width="6" height="6" transform="rotate(45 '+x(n)+' '+y+')" fill="'+c+'"/>':'';
 lines.forEach((r,i)=>{const y=38+i*rh;out+='<rect x="0" y="'+y+'" width="'+w+'" height="'+rh+'" fill="'+(r.header?'#cbd5e1':'#aab5c0')+'" fill-opacity="'+(r.header?'.22':i%2?'.045':'0')+'"/>'+txt(r.name.slice(0,42),r.header?7:17,y+(print?10:14),print?10:11,'currentColor',r.header?'font-weight="bold"':'')+txt(String(r.status||'').slice(0,45),r.header?7:17,y+(print?21:28),print?8:10,'#64748b')+bar(r.bs,r.be,y+2,'#9ca3af')+bar(r.fs,r.fe,y+(print?9:13),'#d49b26')+bar(r.as??r.ae,has(r.ae)?r.ae:has(r.as)?today:null,y+(print?16:24),'#19805b')+mark(r.received,y+5,'#64748b')+mark(r.due,y+5,'#c04f49')+mark(r.forecast,y+(print?11:16),'#d49b26');});
 if(today>=start&&today<=end)out+='<line x1="'+x(today)+'" x2="'+x(today)+'" y1="22" y2="'+h+'" stroke="#c04f49" stroke-width="1.5" stroke-dasharray="4 3"/>';
 return out+'</svg>';
}
function summary(es){return '<table><thead><tr>'+['Project','PO receive','Qty','Material required*','Target delivery','Forecast delivery','Risiko'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+es.map(({p,d,s})=>'<tr><td>'+btn('toggle',(expanded.has(p.id)?'▾ ':'▸ ')+name(p),'data-id="'+esc(p.id)+'"')+'<div class="small muted">'+esc(p.no_project)+' · '+(d.baseline?'Baseline terkunci':'Plan dinamis')+(dirty.has(p.id)?' · belum disimpan':'')+'</div></td><td>'+esc(p.tgl_po||'TBD')+'</td><td>'+qty(p)+'</td><td>'+fmt(s.need)+'</td><td>'+esc(p.tgl_target_kirim||'TBD')+'</td><td>'+fmt(s.forecast)+'</td><td class="'+risk(s)[1]+'">'+esc(risk(s)[0])+'</td></tr>').join('')+'</tbody></table>';}
function materials(es){return '<div class="scroll"><table><thead><tr>'+['Project','Material','Vendor','Status','PIC','Plan release','Plan ready','ETA / forecast','Aktual ready','Variance','Catatan'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+es.flatMap(({p,s})=>s.rows.filter(r=>r.a.kind==='material'&&!r.removed).map(r=>'<tr><td>'+btn('edit-project',name(p),'data-id="'+esc(p.id)+'"')+'</td><td>'+esc(r.a.name)+'</td><td>'+esc(r.a.vendor||'—')+'</td><td class="'+tone(r.a)+'">'+esc(label(r.a))+'</td><td>'+esc(person(r.a.pic))+'</td><td>'+fmt(r.bs)+'</td><td>'+fmt(r.be)+'</td><td>'+fmt(r.fe)+'</td><td>'+fmt(r.ae)+(r.a.knownReady&&!has(r.ae)?'<div class="small muted">Diketahui ready '+esc(r.a.knownReady)+'</div>':'')+'</td><td>'+variance(r)+'</td><td>'+esc(r.a.note||'')+'</td></tr>')).join('')+'</tbody></table></div>';}
const variance=r=>has(r.be)&&has(r.fe)?((r.fe-r.be>0?'+':'')+(r.fe-r.be)+' h'):'—';
function editor({p,d,s}){
 const lock=d.baseline, tools=(editable?btn('save','Simpan '+(dirty.has(p.id)?'*':''),'data-id="'+p.id+'"')+btn('lock',lock?'Revisi baseline':'Lock baseline','data-id="'+p.id+'"')+(lock?btn('unlock','Buka kunci','data-id="'+p.id+'"'):''):'')+btn('print-detail','Cetak detail A4','data-id="'+p.id+'"');
 return '<section class="sheet project" data-id="'+p.id+'"><div class="toolbar"><strong style="font-size:15px">'+esc(name(p))+'</strong><span class="muted">'+esc(p.no_project)+' · '+qty(p)+' panel</span><span class="spacer"></span><span class="'+risk(s)[1]+'">'+esc(risk(s)[0])+'</span>'+tools+'</div>'+
 '<div class="toolbar"><label>Nama tampilan '+input('label',d.label)+'</label><label>Kalender '+select('calendar',[['inherit','Ikuti standar'],['calendar','Hari kalender'],['workday','Hari kerja Senin–Jumat']],d.settings?.calendar||'inherit')+'</label><span>PO: '+esc(p.tgl_po||'TBD')+' · Target: '+esc(p.tgl_target_kirim||'TBD')+' · Forecast: <b>'+fmt(s.forecast)+'</b></span></div>'+
 '<div class="small muted">'+(lock?'Baseline terkunci '+esc(lock.lockedAt?.slice(0,10))+' · target saat lock '+esc(lock.target||'TBD')+' · '+(d.baseline_history||[]).length+' riwayat revisi':'Plan masih dinamis, dihitung mundur dari target delivery.')+'</div>'+
 ((d.baseline_history||[]).length?'<details class="sheet"><summary>Riwayat baseline ('+d.baseline_history.length+')</summary>'+d.baseline_history.slice().reverse().map(b=>'<div class="note"><b>Target '+esc(b.target||'TBD')+' · dikunci '+esc(b.lockedAt?.slice(0,10)||'—')+' · direvisi '+esc(b.archivedAt?.slice(0,10)||'—')+'</b><table><thead><tr><th>Aktivitas</th><th>Plan mulai</th><th>Plan selesai</th></tr></thead><tbody>'+Object.values(b.rows||{}).map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.start||'—')+'</td><td>'+esc(r.end||'—')+'</td></tr>').join('')+'</tbody></table></div>').join('')+'</details>':'')+(lock&&lock.target!==p.tgl_target_kirim?'<div class="note warn">Target PO berubah sejak baseline dikunci. Forecast dibandingkan dengan target PO terkini; revisi baseline hanya jika disepakati.</div>':'')+
 (s.unknown.length?'<div class="note warn">Belum pasti: '+esc(s.unknown.join(' · '))+'</div>':'')+(s.warnings.length?'<div class="note warn">'+esc(s.warnings.join(' · '))+'</div>':'')+
 d.activities.map((a,i)=>{
 const r=s.rows.find(x=>x.a.id===a.id),m=a.kind==='material',dep=dependencies(d.activities)[a.id], std=global.template.find(t=>t.key===a.stdKey);
 const fields=[['Nama aktivitas',input('name',a.name)],['Tipe',select('kind',[['material','Material'],['work','Produksi']],a.kind)],['Status',select('status',statusMap[a.kind],a.status)],['Lead time (hari)',input('days',r.days,'number','min="0" max="365"')+(std?'<label class="small"><input type="checkbox" data-f="inherit" '+(!a.override?'checked':'')+(editable?'':' disabled')+'> Ikuti standar ('+nday(std.days)+')</label>':'')],...(m?[['Vendor',input('vendor',a.vendor)]]:[]),['PIC',select('pic',[['','Belum ditentukan'],...people.map(x=>[x.id,x.full_name]),...(a.pic&&!people.some(x=>x.id===a.pic)?[[a.pic,'PIC lama / nonaktif']]:[])],a.pic)], [m?'Estimasi release / DP':'Forecast start',input('forecastStart',a.forecastStart,'date')],[m?'ETA workshop':'Forecast finish (batas akhir)',input('forecastEnd',a.forecastEnd,'date')],[m?'Aktual release / DP':'Actual start',input('actualStart',a.actualStart,'date')],[m?'Aktual ready':'Actual finish (batas akhir)',input('actualEnd',a.actualEnd,'date')],['Progress (%)',input('progress',a.progress??'','number','min="0" max="100"')],['Catatan',input('note',a.note)]];
 return '<details class="activity" data-a="'+esc(a.id)+'"><summary><strong>'+esc(a.name)+'</strong><span class="'+tone(a)+'">'+esc(label(a))+'</span><span class="muted small">'+r.days+' h'+(a.progress!==null&&a.progress!==undefined?' · '+a.progress+'%':'')+' · Plan '+range(r.bs,r.be)+' · FC '+range(r.fs,r.fe)+' · Actual '+actrange(r)+' · Δ '+variance(r)+'</span></summary><div class="editrow" style="margin-top:10px">'+fields.map(([l,f])=>'<label>'+esc(l)+f+'</label>').join('')+'</div><div class="toolbar small"><b>Dependency</b>'+select('depMode',[['auto','Otomatis'],['manual','Pilih pendahulu']],Array.isArray(a.deps)?'manual':'auto')+'<span class="muted">'+esc(dep.map(id=>d.activities.find(x=>x.id===id)?.name).filter(Boolean).join(', ')||'Tidak ada pendahulu')+'</span></div>'+(Array.isArray(a.deps)?'<div class="dep-list">'+d.activities.filter(x=>x.id!==a.id).map(x=>'<label><input type="checkbox" data-f="dep" value="'+esc(x.id)+'" '+(dep.includes(x.id)?'checked':'')+(editable?'':' disabled')+'>'+esc(x.name)+'</label>').join('')+'</div>':'')+(editable?'<div class="toolbar">'+btn('up','↑ Urutan')+btn('down','↓ Urutan')+btn('remove','Hapus aktivitas')+'</div>':'')+'</details>';
 }).join('')+(editable?'<div class="toolbar">'+btn('add-material','+ Material','data-id="'+p.id+'"')+btn('add-work','+ Aktivitas','data-id="'+p.id+'"')+btn('split','Bagi assembly awal / final','data-id="'+p.id+'"')+'</div>':'')+'</section>';
}
function settings(){return '<section class="sheet"><h3>Parameter & Settings</h3><div class="toolbar"><label>Kalender default '+select('gcalendar',[['calendar','Hari kalender'],['workday','Hari kerja Senin–Jumat']],global.calendar)+'</label><label>Hari libur tambahan (YYYY-MM-DD, koma) '+input('gholidays',(global.holidays||[]).join(', '))+'</label></div><div class="note small">Standar lead time berlaku pada aktivitas yang mencentang Ikuti standar. Template dipakai saat membuat MPS baru; perubahan nama, urutan dan penambahan template tidak mengubah struktur project yang sudah tersimpan. Dependency otomatis: semua material sebelum work pertama, kemudian work berurutan. Dependency template dapat diubah untuk project baru. Override dependency tersedia per project.</div><details class="sheet"><summary>Panduan status dan forecast</summary><p><b>Material</b>: Belum PK = belum diajukan; Menunggu Approval = menunggu persetujuan; Belum PO = belum dipesan; Menunggu Pembayaran = menunggu DP/pencairan; Proses Pengadaan = pembelian/pabrikasi berjalan; Dalam Pengiriman = menuju workshop; Ready = tersedia; Belum Konfirmasi = tahap belum diketahui; N/A = tidak diperlukan.</p><p><b>Produksi</b>: Not Started = belum mulai; In Progress = berjalan (isi aktual mulai); On Hold = tertahan (isi estimasi lanjut); Completed = selesai (isi aktual selesai); N/A = tidak diperlukan.</p><p>ETA adalah parameter, bukan status. Tanggal estimasi sebelum pembayaran bersifat skenario. Progress (%) bersifat monitoring dan tidak menggeser forecast tanpa perubahan tanggal/durasi.</p></details><div class="scroll"><table><thead><tr><th>Aktivitas template</th><th>Tipe</th><th>Hari</th><th>Dependency default</th><th>Aksi</th></tr></thead><tbody>'+global.template.map((t,i)=>'<tr data-t="'+i+'"><td>'+input('tname',t.name)+'</td><td>'+select('tkind',[['material','Material'],['work','Produksi']],t.kind)+'</td><td>'+input('tdays',t.days,'number','min="0" max="365"')+'</td><td>'+select('tdepMode',[['auto','Otomatis'],['manual','Pilih pendahulu']],Array.isArray(t.deps)?'manual':'auto')+(Array.isArray(t.deps)?'<div class="dep-list">'+global.template.filter(x=>x.key!==t.key).map(x=>'<label><input type="checkbox" data-f="tdep" value="'+esc(x.key)+'" '+(t.deps.includes(x.key)?'checked':'')+(editable?'':' disabled')+'>'+esc(x.name)+'</label>').join('')+'</div>':'')+'</td><td>'+(editable?btn('tup','↑')+btn('tdown','↓')+btn('tdelete','Hapus'):'')+'</td></tr>').join('')+'</tbody></table></div>'+(editable?'<div class="toolbar">'+btn('tadd','+ Template aktivitas')+btn('gsave','Simpan standar '+(globalDirty?'*':''))+'</div>':'')+'</section>';}
function render(){
 if(!host?.isConnected)return;
 const opened=new Set(Array.from(host.querySelectorAll('details[open]'),e=>e.closest('[data-id]')?.dataset.id+'|'+e.dataset.a));
 const scrolls=Array.from(host.querySelectorAll('.scroll'),e=>e.scrollLeft);
 const es=entries();
 const focused=document.activeElement, focusKey=focused&&host.contains(focused)&&focused.dataset.f?{id:focused.closest('[data-id]')?.dataset.id,a:focused.closest('[data-a]')?.dataset.a,t:focused.closest('[data-t]')?.dataset.t,f:focused.dataset.f,v:focused.value,sel:typeof focused.selectionStart==='number'?[focused.selectionStart,focused.selectionEnd]:null}:null;
 host.innerHTML='<div class="toolbar tabs">'+[['schedule','Master Schedule'],['material','Material Monitoring'],['settings','Parameter & Settings']].map(([v,l])=>'<button type="button" class="btn btn-ghost btn-sm '+(tab===v?'active':'')+'" data-act="tab" data-tab="'+v+'">'+esc(l)+'</button>').join('')+'</div>'+
 '<div class="toolbar"><select id="mpsFilter2">'+opts([['planned','Project MPS tersimpan'],['active','Seluruh PO aktif'],['all','Semua PO']],filter)+'</select><input id="mpsSearch2" placeholder="Cari project / PO" value="'+esc(search)+'"><select id="mpsScale2">'+opts([['week','Mingguan'],['day','Harian']],scale)+'</select><select id="mpsMode2">'+opts([['asap','Forecast: ASAP'],['baseline','Forecast: mengikuti Plan']],mode)+'</select>'+btn('expand','Buka semua')+btn('collapse','Tutup semua')+btn('refresh','Refresh PO')+btn('print-summary','Cetak summary A3')+'</div>'+
 (notice?'<div class="note">'+esc(notice)+'</div>':'')+
 (tab==='settings'?settings():tab==='material'?materials(es):'<div class="cards">'+[['Project',es.length],['Panel',es.reduce((n,e)=>n+qty(e.p),0)],['At Risk / Delayed',es.filter(e=>['bad','warn'].includes(risk(e.s)[1])&&risk(e.s)[0]!=='No Buffer').length],['Forecast TBD',es.filter(e=>!has(e.s.forecast)).length]].map(([l,n])=>'<div class="sheet"><span class="small muted">'+l+'</span><strong>'+n+'</strong></div>').join('')+'</div><div class="scroll">'+summary(es)+'</div><div class="note small">■ Plan (abu-abu) · <span style="color:#d49b26">■ Forecast (kuning)</span> · <span style="color:#19805b">■ Actual (hijau)</span> · garis merah Today · berlian merah Target · berlian abu-abu PO. *Material required = batas mulai produksi pertama; lihat setiap material untuk tanggal kebutuhan khusus. Tanggal selesai = batas eksklusif, bukan hari terakhir bekerja. Tidak termasuk transportasi/kapasitas kecuali ditambah sebagai aktivitas.</div><div class="scroll gantt">'+gantt(es)+'</div>'+es.filter(e=>expanded.has(e.p.id)).map(editor).join(''));
 host.querySelectorAll('details').forEach(e=>{if(opened.has(e.closest('[data-id]')?.dataset.id+'|'+e.dataset.a))e.open=true;});
 host.querySelectorAll('.scroll').forEach((e,i)=>{e.scrollLeft=scrolls[i]||0;});
 if(focusKey){const match=Array.from(host.querySelectorAll('[data-f]')).find(e=>e.dataset.f===focusKey.f&&e.closest('[data-id]')?.dataset.id===focusKey.id&&e.closest('[data-a]')?.dataset.a===focusKey.a&&e.closest('[data-t]')?.dataset.t===focusKey.t&&(!['dep','tdep'].includes(focusKey.f)||e.value===focusKey.v));if(match){match.focus({preventScroll:true});if(focusKey.sel&&match.setSelectionRange)try{match.setSelectionRange(...focusKey.sel);}catch(_){}}}
}
async function load(){
 if(busy)return;busy=true;host.textContent='Memuat data MPS...';
 try{
 const [p,m,g,u]=await Promise.all([sb.from('purchase_orders').select('id,no_project,no_po,customer_name,project_name,tgl_po,tgl_target_kirim,tgl_kirim_aktual,status,po_items(category,qty,is_produksi)').order('tgl_po',{ascending:false}),sb.from('mps_plans').select('*'),sb.from('mps_settings').select('*').eq('id',1).single(),sb.from('app_users').select('id,full_name').eq('is_active',true).order('full_name')]);
 if(p.error||m.error||g.error)throw p.error||m.error||g.error;
 pos=p.data||[];plans=Object.fromEntries((m.data||[]).map(x=>[x.po_id,x]));globalRow=g.data;global={...cp(defaults),...g.data.config};people=u.error?[]:u.data||[];drafts={};dirty.clear();globalDirty=false;notice=u.error?'Daftar PIC gagal dimuat: '+u.error.message:'';render();
 }catch(e){host.innerHTML='<div class="note bad">'+esc(e.message||e)+'</div>'+btn('refresh','Coba lagi');}finally{busy=false;}
}
async function save(id){
 if(!editable||busy)return;const d=get(pos.find(p=>p.id===id)),p=pos.find(p=>p.id===id);if(!d||!p)return;
 if(!d.activities.length||d.activities.length>80||d.activities.some(a=>!a.name.trim())){notice='Aktivitas harus 1–80 baris dan nama wajib diisi.';render();return;}
 if(calculate(p,d,global).cyclic){notice='Dependency melingkar; perbaiki sebelum simpan.';render();return;}
 const snapshot=cp(d),stamp=new Date().toISOString(),payload={label:snapshot.label,activities:snapshot.activities,settings:snapshot.settings||{},baseline:snapshot.baseline||null,baseline_history:snapshot.baseline_history||[],updated_at:stamp};
 busy=true;
 try{const req=plans[id]?sb.from('mps_plans').update(payload).eq('po_id',id).eq('updated_at',plans[id].updated_at).select():sb.from('mps_plans').insert({...payload,po_id:id}).select();const {data,error}=await req;if(error||!data?.length)throw error||Error('Data telah berubah oleh user lain. Refresh sebelum menyimpan ulang.');plans[id]=data[0];if(JSON.stringify(drafts[id])===JSON.stringify(snapshot)){drafts[id]=cp(data[0]);dirty.delete(id);}notice='MPS tersimpan: '+snapshot.label;}catch(e){notice='Gagal simpan: '+(e.message||e);}finally{busy=false;render();}
}
async function saveGlobal(){
 if(!editable||busy)return;if(!global.template.length||global.template.length>80||global.template.some(t=>!t.name.trim())){notice='Template harus 1–80 baris dengan nama terisi.';render();return;}
 if((global.holidays||[]).some(x=>!has(dn(x)))){notice='Format tanggal libur tidak valid.';render();return;}
 if(calculate({},{activities:newPlanActivities(global.template)},global).cyclic){notice='Dependency template melingkar; perbaiki sebelum menyimpan.';render();return;}
 busy=true;try{const {data,error}=await sb.from('mps_settings').update({config:global,updated_at:new Date().toISOString()}).eq('id',1).eq('updated_at',globalRow.updated_at).select();if(error||!data?.length)throw error||Error('Standar sudah berubah oleh pengguna lain. Refresh.');globalRow=data[0];globalDirty=false;notice='Parameter standar tersimpan.';}catch(e){notice='Gagal simpan: '+(e.message||e);}finally{busy=false;render();}
}
function printReport(id){
 const es=entries().filter(e=>!id||e.p.id===id);if(!es.length)return;
 const w=window.open('','_blank');if(!w){notice='Popup diblokir browser; izinkan popup untuk mencetak.';render();return;}
 const details=id?es.map(({p,s})=>'<h2>'+esc(name(p))+'</h2><table><thead><tr>'+['Aktivitas','Status','PIC / vendor','LT','Plan','Forecast','Actual','Δ','Catatan'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+s.rows.map(r=>'<tr><td>'+esc(r.a.name)+'</td><td>'+esc(label(r.a))+'</td><td>'+esc([person(r.a.pic),r.a.vendor].filter(Boolean).join(' / '))+'</td><td>'+r.days+'</td><td>'+range(r.bs,r.be)+'</td><td>'+range(r.fs,r.fe)+'</td><td>'+actrange(r)+'</td><td>'+variance(r)+'</td><td>'+esc(r.a.note||'')+'</td></tr>').join('')+'</tbody></table>'):'';
 const summaryTable='<table><thead><tr>'+['Project','PO receive','Panel','Target','Forecast','Risiko / kendala'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+es.map(({p,s})=>'<tr><td>'+esc(name(p))+'<br>'+esc(p.no_project)+'</td><td>'+esc(p.tgl_po||'TBD')+'</td><td>'+qty(p)+'</td><td>'+esc(p.tgl_target_kirim||'TBD')+'</td><td>'+fmt(s.forecast)+'</td><td>'+esc(risk(s)[0])+'<br>'+esc(s.unknown.filter(x=>!x.includes('menunggu dependency')).join('; '))+'</td></tr>').join('')+'</tbody></table>';
 w.document.write('<!doctype html><html><head><meta charset="utf-8"><title>MPS SAE</title><style>@page{size:'+(id?'A4':'A3')+' landscape;margin:10mm}body{font:11px Arial;color:#172033;margin:0}h1{font-size:19px;margin:0}h2{font-size:13px}p{margin:7px 0}table{width:100%;border-collapse:collapse;margin:10px 0;table-layout:auto}th,td{border:1px solid #ccd3db;padding:5px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#eef2f6}thead{display:table-header-group}tr{break-inside:avoid}svg{max-width:100%;height:auto;display:block}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}.no{margin:10px 0}@media print{.no{display:none}}</style></head><body><button class="no" onclick="window.print()">Cetak / Save as PDF</button><h1>PT SARANA ANDALAN ELEKTRIKA · MASTER PRODUCTION SCHEDULE</h1><p>'+(id?'Detail project · A4 landscape':'Management summary · A3 landscape')+' · '+fmt(nowDay())+(dirty.size||globalDirty?' · DRAFT (perubahan belum disimpan)':'')+'</p>'+summaryTable+'<p>■ Plan: abu-abu · <span style="color:#d49b26">■ Forecast: kuning</span> · <span style="color:#19805b">■ Actual: hijau</span> · garis merah: Today</p>'+gantt(es,true,!!id)+details+'<p>Target & PO receive dari sistem. Tanggal selesai adalah batas akhir eksklusif. Belum termasuk kapasitas dan transportasi kecuali diinput.</p></body></html>');w.document.close();
}
let pendingRender=null, pointerBusy=false;
function queueRender(){clearTimeout(pendingRender);pendingRender=setTimeout(()=>{if(pointerBusy){queueRender();return;}pendingRender=null;render();},100);}
function change(ev){
 const el=ev.target,f=el.dataset.f;
 if(el.id==='mpsFilter2'){filter=el.value;render();return;}if(el.id==='mpsSearch2'){search=el.value;render();return;}if(el.id==='mpsScale2'){scale=el.value;render();return;}if(el.id==='mpsMode2'){mode=el.value;render();return;}
 if(!editable||!f)return;
 if(f==='gcalendar'||f==='gholidays'||f.startsWith('t')){if(f==='gcalendar')global.calendar=el.value;else if(f==='gholidays')global.holidays=el.value.split(/[,;\s]+/).filter(Boolean);else{const t=global.template[Number(el.closest('[data-t]')?.dataset.t)];if(!t)return;if(f==='tname')t.name=el.value;if(f==='tkind')t.kind=el.value;if(f==='tdays')t.days=nday(el.value);if(f==='tdepMode'){if(el.value==='auto')t.deps=null;else{const list=global.template.map(x=>({...x,id:x.key,status:'plan'}));t.deps=dependencies(list)[t.key];}}if(f==='tdep')t.deps=el.checked?[...new Set([...(t.deps||[]),el.value])]:(t.deps||[]).filter(x=>x!==el.value);}globalDirty=true;queueRender();return;}
 const id=el.closest('[data-id]')?.dataset.id,d=drafts[id];if(!d)return;
 if(f==='label')d.label=el.value;else if(f==='calendar')d.settings={...(d.settings||{}),calendar:el.value};else{
 const a=d.activities.find(x=>x.id===el.closest('[data-a]')?.dataset.a);if(!a)return;
 if(f==='days'){a.days=nday(el.value);a.override=true;}
 else if(f==='progress'){a.progress=el.value===''?null:Math.max(0,Math.min(100,Number(el.value)||0));}
 else if(f==='inherit'){a.override=!el.checked;if(!a.override){const t=global.template.find(x=>x.key===a.stdKey);if(t)a.days=t.days;}}
 else if(f==='depMode'){a.deps=el.value==='auto'?null:dependencies(d.activities)[a.id];}
 else if(f==='dep'){a.deps=el.checked?[...new Set([...(a.deps||[]),el.value])]:(a.deps||[]).filter(x=>x!==el.value);}
 else if(f==='kind'){a.kind=el.value;a.status=a.kind==='material'?'unconfirmed':'plan';a.stdKey=null;a.override=true;a.deps=null;a.forecastStart=a.forecastEnd=a.actualStart=a.actualEnd=a.knownReady='';}
 else{a[f]=el.value;if(f==='status'&&a.kind==='material'&&a.status==='ready'&&!a.actualEnd&&!a.knownReady)a.knownReady=iso(nowDay());}
 }
 dirty.add(id);queueRender();
}
function click(ev){
 const b=ev.target.closest('[data-act]');if(!b||b.disabled)return;clearTimeout(pendingRender);pendingRender=null;const act=b.dataset.act,id=b.dataset.id||b.closest('[data-id]')?.dataset.id;
 if(act==='tab'){tab=b.dataset.tab;render();return;}
 if(act==='toggle'||act==='edit-project'){if(act==='edit-project'){tab='schedule';expanded.add(id);}else expanded.has(id)?expanded.delete(id):expanded.add(id);render();return;}
 if(act==='expand'){selected().forEach(p=>expanded.add(p.id));render();return;}if(act==='collapse'){expanded.clear();render();return;}
 if(act==='refresh'){if((dirty.size||globalDirty)&&!confirm('Buang perubahan yang belum disimpan?'))return;load();return;}
 if(act==='print-summary'||act==='print-detail'){printReport(act==='print-detail'?id:null);return;}
 if(!editable||busy)return;
 if(act==='gsave'){saveGlobal();return;}
 if(act.startsWith('t')){const i=Number(b.closest('[data-t]')?.dataset.t);if(act==='tadd'){if(global.template.length>=80)return;global.template.push({key:uid(),name:'Aktivitas baru',kind:'work',days:1});}else if(act==='tdelete'){if(!confirm('Hapus dari template project baru?'))return;const [removed]=global.template.splice(i,1);if(removed)for(const t of global.template)if(Array.isArray(t.deps))t.deps=t.deps.filter(x=>x!==removed.key);}else if(act==='tup'&&i>0)[global.template[i-1],global.template[i]]=[global.template[i],global.template[i-1]];else if(act==='tdown'&&i<global.template.length-1)[global.template[i+1],global.template[i]]=[global.template[i],global.template[i+1]];else return;globalDirty=true;render();return;}
 const p=pos.find(x=>x.id===id),d=p&&get(p);if(!d)return;
 if(act==='save'){save(id);return;}
 if(act==='lock'||act==='unlock'){
   const s=calculate(p,{...d,baseline:null},global);
   if(act==='lock'&&(s.cyclic||!has(s.due))){notice='Tidak bisa mengunci: target atau dependency belum valid.';render();return;}
   if(!confirm(act==='unlock'?'Buka kunci dan simpan baseline lama ke riwayat?':d.baseline?'Revisi baseline? Versi lama tetap disimpan.':'Kunci baseline dari parameter saat ini?'))return;
   if(d.baseline)d.baseline_history=[...(d.baseline_history||[]),{...cp(d.baseline),archivedAt:new Date().toISOString(),archivedBy:currentUser.id}];
   d.baseline=act==='unlock'?null:{lockedAt:new Date().toISOString(),lockedBy:currentUser.id,target:p.tgl_target_kirim,rows:s.dynamic,calendar:cfg(global,d.settings)};
 }else if(act==='add-material'||act==='add-work'){if(d.activities.length>=80)return;d.activities.push(makeAct({name:act==='add-material'?'Material baru':'Aktivitas baru',kind:act==='add-material'?'material':'work',days:act==='add-material'?7:1}));}
 else if(act==='split'){
   const a=d.activities.find(x=>x.stdKey==='assembly'&&x.kind==='work');if(!a||a.status!=='plan'||a.actualStart||a.actualEnd||d.activities.length>=80){notice='Assembly standar belum ditemukan / sudah berjalan. Atur dependency manual.';render();return;}
   const days=duration(a,global),value=prompt('Durasi assembly awal (hari). Total assembly tetap '+days+' hari.','');if(value===null)return;const n=Number(value);if(!value.trim()||!Number.isInteger(n)||n<0||n>days){notice='Durasi awal harus 0–'+days+' hari.';render();return;}
   const all=d.activities.filter(x=>x.kind==='material').map(x=>x.id),mod=d.activities.filter(x=>x.kind==='material'&&x.stdKey==='modul').map(x=>x.id);if(!mod.length){notice='Material Modul belum ditemukan; atur dependency manual.';render();return;}
   const final=makeAct({name:'Final assembly & wiring',kind:'work',days:days-n});final.deps=[a.id,...mod];a.name='Assembly awal';a.days=n;a.override=true;a.stdKey=null;a.deps=all.filter(x=>!mod.includes(x));const at=d.activities.indexOf(a);d.activities.splice(at+1,0,final);
   for(const x of d.activities){if(x!==a&&x!==final&&Array.isArray(x.deps)&&x.deps.includes(a.id))x.deps=x.deps.map(v=>v===a.id?final.id:v);}
 }else{
   const i=d.activities.findIndex(x=>x.id===b.closest('[data-a]')?.dataset.a);if(i<0)return;
   if(act==='remove'){if(!confirm('Hapus '+d.activities[i].name+'?'))return;const [a]=d.activities.splice(i,1);for(const x of d.activities)if(Array.isArray(x.deps))x.deps=x.deps.filter(v=>v!==a.id);}
   else if(act==='up'&&i>0)[d.activities[i-1],d.activities[i]]=[d.activities[i],d.activities[i-1]];
   else if(act==='down'&&i<d.activities.length-1)[d.activities[i+1],d.activities[i]]=[d.activities[i],d.activities[i+1]];else return;
 }
 dirty.add(id);render();
}
window.renderMPSModule=function(){
 const main=document.getElementById('mainContent');if(!currentUser||!can('po_view')){main.textContent='Akses MPS tidak tersedia.';return;}
 if(actor!==currentUser.id){actor=currentUser.id;pos=[];plans={};drafts={};dirty.clear();expanded.clear();globalDirty=false;filter='planned';tab='schedule';search='';}
 editable=['owner','admin','direktur'].includes(currentUser.role);css();
 main.innerHTML='<div class="topbar"><button class="btn btn-ghost btn-sm icon-only" onclick="openSidebar()">☰</button><div><div class="page-title">Master Production Schedule</div><div class="page-sub">SAE · Production & Material Planning v2</div></div></div><div class="page-body mps2" id="mpsRoot"></div>';
 host=document.getElementById('mpsRoot');host.addEventListener('click',click);host.addEventListener('change',change);host.addEventListener('pointerdown',()=>{pointerBusy=true;},{capture:true});host.addEventListener('pointerup',()=>{pointerBusy=false;},{capture:true});host.addEventListener('pointercancel',()=>{pointerBusy=false;},{capture:true});host.addEventListener('pointerleave',()=>{pointerBusy=false;});if(dirty.size||globalDirty)render();else load();
};
})();