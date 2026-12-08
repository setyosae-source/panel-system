/* PK realization: read-only report preparation. Source transactions are never edited. */
let pkRealizationState = null;
let pkRealizationPdfLoader = null;
const pkRealizationMoney = value => Number(value).toLocaleString('id-ID',{minimumFractionDigits:0,maximumFractionDigits:2});
const pkRealizationCents = value => Math.round(Number(value)*100);

function pkRealizationRows(orders,events,legacy,items) {
 const rows=[];
 for(const o of orders) {
  const related=events.filter(e=>e.order_id===o.id);
  const paid=related.reduce((n,e)=>n+(e.kind==='payment'?pkRealizationCents(e.amount):e.kind==='refund'?-pkRealizationCents(e.amount):0),0)/100;
  const cancelled=related.filter(e=>e.kind==='cancellation').reduce((n,e)=>n+pkRealizationCents(e.amount),0)/100;
  const allocated=o.cancelled_at?0:Math.max(0,(pkRealizationCents(o.total)-pkRealizationCents(cancelled))/100);
  if(paid<=0&&allocated<=0)continue;
  const dates=related.filter(e=>e.kind==='payment').map(e=>e.event_date).sort();
  rows.push({id:o.id,orderId:o.id,date:dates[0]||o.order_date,description:[o.supplier,o.order_number].filter(Boolean).join(' / '),amount:paid,editable:false,selected:true,pk:allocated,realization:paid,reference:o.order_number});
 }
 for(const r of legacy) {
  if(!r.paid_at)continue;
  const item=items.find(x=>String(x.id)===String(r.pk_item_id));
  const raw=r.stage_details?.['2']?.payment_amount;
  const amount=raw==null||raw===''||!Number.isFinite(Number(raw))||Number(raw)<0?null:Number(raw);
  rows.push({id:'legacy-'+r.id,date:r.paid_at,description:[r.supplier,r.order_reference,item?.component_name||'Material histori lama'].filter(Boolean).join(' / '),amount,editable:amount===null||!item,selected:true,pk:item?Number(item.subtotal||Number(item.qty_pk)*Number(item.unit_price)):null,realization:amount,reference:r.order_reference||'Histori lama'});
 }
 return rows.sort((a,b)=>String(a.date).localeCompare(String(b.date))||a.description.localeCompare(b.description));
}

function pkRealizationSummary(rows,budget) {
 const chosen=rows.filter(r=>r.selected);
 const missing=chosen.filter(r=>r.amount==null||r.amount===''||!Number.isFinite(Number(r.amount))||Number(r.amount)<0||r.pk==null||r.pk===''||!Number.isFinite(Number(r.pk))||Number(r.pk)<0);
 const total=chosen.reduce((n,r)=>n+(missing.includes(r)?0:pkRealizationCents(r.amount)),0)/100;
 const allocated=chosen.reduce((n,r)=>n+(Number.isFinite(Number(r.pk))?pkRealizationCents(r.pk):0),0)/100;
 return {rows:chosen,missing,total,allocated,budget:Number(budget||0),difference:(pkRealizationCents(budget||0)-pkRealizationCents(total))/100};
}

async function openPKRealizationReport(pkId,poId) {
 if(!can('pk_procurement_view')){toast('Tidak punya akses Pengadaan PK');return;}
 try {
  const [pkResult,orders,legacy,pkDocs]=await Promise.all([
   sb.from('po_pk').select('*,po_pk_items:po_pk_items!po_pk_items_pk_id_fkey(*),purchase_orders:purchase_orders!po_pk_po_id_fkey1(id,no_po,no_project,customer_name,project_name)').eq('id',pkId).single(),
   pkPurchaseFetchAll(()=>sb.from('pk_purchase_orders').select('*').eq('pk_id',pkId).order('created_at').order('id')),
   pkPurchaseFetchAll(()=>sb.from('po_pk_procurement').select('*').eq('pk_id',pkId).order('id')),
   pkPurchaseFetchAll(()=>sb.from('pk_docs').select('*').eq('pk_id',pkId).order('created_at').order('id'))
  ]);
  if(pkResult.error)throw pkResult.error;
  const pk=pkResult.data,events=[],docs=[];
  for(let i=0;i<orders.length;i+=50) {
   const ids=orders.slice(i,i+50).map(o=>o.id);
   const [ev,files]=await Promise.all([
    pkPurchaseFetchAll(()=>sb.from('pk_purchase_events').select('*').in('order_id',ids).order('created_at').order('id')),
    pkPurchaseFetchAll(()=>sb.from('pk_purchase_documents').select('*').in('order_id',ids).order('created_at').order('id'))
   ]);
   events.push(...ev);docs.push(...files.map(d=>({...d,bucket:'pk-purchase-docs',selected:true,orderNumber:orders.find(o=>o.id===d.order_id)?.order_number||''})));
  }
  docs.push(...pkDocs.map(d=>({...d,bucket:'po-docs',selected:true,orderNumber:'Dokumen PK'})));
  const po=pk.purchase_orders||{};
  pkRealizationState={pk,po,orders,events,rows:pkRealizationRows(orders,events,legacy,pk.po_pk_items||[]),docs,localFiles:[],busy:false};
  const s=pkRealizationState;
  closeModal('pkRealizationReport');
  openModal(`<div class="modal" style="width:min(96vw,1100px);max-width:1100px"><div class="modal-header"><div><h2>Laporan Realisasi PK</h2><div style="font-size:14px;color:var(--text3)">${escapeHtml(pk.no_pk||pk.id)} · ${escapeHtml(po.project_name||pk.keperluan||'')}</div></div><button class="btn btn-ghost" onclick="closeModal('pkRealizationReport')">✕</button></div><div class="modal-body">
   <div style="font-size:14px;color:var(--text3)">Susunan mengikuti contoh Tamarin. PK berisi alokasi anggaran transaksi aktif setelah pembatalan. Realisasi berisi pembayaran dikurangi refund; selisih = PK - realisasi. Alokasi transaksi berbeda dari keseluruhan nilai sumber budget. Perubahan form hanya berlaku pada laporan ini.</div>
   <div class="form-grid">${[
    ['pkRealNo','No. Laporan',pk.no_pk||pk.id],['pkRealDiv','Divisi',''],['pkRealProject','Proyek',po.project_name||pk.keperluan||''],['pkRealRef','Reff No.',po.no_project||po.no_po||''],['pkRealCity','Kota','Bekasi'],['pkRealBy','Diajukan oleh',currentUser?.full_name||''],['pkRealApproved','Disetujui oleh','']
   ].map(([id,label,val])=>`<div class="form-row"><label for="${id}">${label}</label><input id="${id}" value="${escapeHtml(val)}" maxlength="180"></div>`).join('')}
   <div class="form-row"><label for="pkRealDate">Tanggal laporan</label><input type="date" id="pkRealDate" value="${today()}"></div></div>
   <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><strong>Rincian Realisasi</strong><button class="btn btn-sm" onclick="pkRealizationAddRow()">+ Baris Manual</button></div>
   <div id="pkRealRows" class="table-wrap" style="overflow:auto;max-height:42vh"></div>
   <div id="pkRealSummary" role="status" style="font-size:15px"></div>
   <div style="font-size:14px;color:var(--text3)">${orders.filter(o=>!s.rows.some(r=>r.orderId===o.id)).length} order yang sudah batal tanpa pembayaran bersih tidak masuk laporan. Pembayaran yang tanggal transfernya belum dikonfirmasi mengikuti tanggal pencatatan di sistem.</div>
   <div class="form-row"><label for="pkRealNote">Catatan laporan (opsional)</label><textarea id="pkRealNote" maxlength="1500" placeholder="Misalnya: realisasi sementara; dokumen yang masih ditunggu..."></textarea></div>
   <strong>Lampiran untuk PDF Bundle</strong><div style="font-size:14px;color:var(--text3)">Urutan lampiran mengikuti urutan transaksi laporan. Dokumen order yang tidak dipilih tidak ikut bundle. PDF dan foto digabung menjadi satu PDF.</div>
   <div id="pkRealDocs" style="display:grid;gap:7px"></div>
   <div class="form-row"><label for="pkRealLocal">Tambahkan lampiran dari perangkat</label><input type="file" id="pkRealLocal" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onchange="pkRealizationAddFiles(this)"><small style="font-size:14px">Maksimal 10 MB per file; file tambahan hanya digunakan untuk PDF ini.</small></div>
   <div id="pkRealStatus" role="status" style="font-size:14px;white-space:pre-wrap"></div>
  </div><div class="modal-footer" style="flex-wrap:wrap"><button class="btn" onclick="closeModal('pkRealizationReport')">Tutup</button><button class="btn" data-pk-real-export onclick="exportPKRealization(false)">PDF Laporan Saja</button><button class="btn btn-primary" data-pk-real-export onclick="exportPKRealization(true)">PDF + Lampiran</button></div></div>`,'pkRealizationReport',true);
  pkRealizationRenderRows();pkRealizationRenderDocs();
 }catch(e){toast('Gagal membuka realisasi PK: '+(e.message||e));}
}

function pkRealizationRenderRows() {
 const s=pkRealizationState,host=document.getElementById('pkRealRows');if(!s||!host)return;
 host.innerHTML=`<table style="min-width:780px;width:100%"><thead><tr><th>Ikut</th><th>Uraian</th><th>PK / Alokasi (Rp)</th><th>Realisasi (Rp)</th><th>Selisih (Rp)</th></tr></thead><tbody>${s.rows.map((r,i)=>`<tr><td><input type="checkbox" aria-label="Sertakan baris ${i+1}" ${r.selected?'checked':''} onchange="pkRealizationEdit(${i},'selected',this.checked)"></td><td><input aria-label="Uraian baris ${i+1}" style="min-width:240px;width:100%" value="${escapeHtml(r.description)}" maxlength="300" oninput="pkRealizationEdit(${i},'description',this.value)"><small style="font-size:13px;color:var(--text3)">${escapeHtml(r.reference||'Manual')} · ${escapeHtml(r.date||'')}</small></td>${['pk','realization'].map(k=>`<td><input type="number" min="0" step=".01" aria-label="${k==='pk'?'PK':'Realisasi'} baris ${i+1}" style="width:110px" value="${r[k]??''}" ${r.editable?'':'readonly'} oninput="pkRealizationEdit(${i},'${k}',this.value)"></td>`).join('')}<td style="text-align:right;white-space:nowrap">${r.pk==null||r.amount==null?'Belum lengkap':pkRealizationMoney((pkRealizationCents(r.pk)-pkRealizationCents(r.amount))/100)}</td></tr>`).join('')||'<tr><td colspan="5">Belum ada pembayaran tercatat. Tambahkan baris manual bila diperlukan.</td></tr>'}</tbody></table>`;
 pkRealizationRefreshSummary();
}

function pkRealizationEdit(i,key,value) {
 const s=pkRealizationState;if(!s||s.busy||!s.rows[i])return;
 if(['amount','pk','realization'].includes(key)&&!s.rows[i].editable)return;
 s.rows[i][key]=value;if(key==='realization')s.rows[i].amount=value;pkRealizationRefreshSummary();
 if(['pk','realization'].includes(key)){const row=document.getElementById('pkRealRows')?.querySelectorAll('tbody tr')[i];if(row)row.lastElementChild.textContent=s.rows[i].pk==null||s.rows[i].amount==null?'Belum lengkap':pkRealizationMoney((pkRealizationCents(s.rows[i].pk)-pkRealizationCents(s.rows[i].amount))/100);}
 if(key==='selected')pkRealizationRenderDocs();
}

function pkRealizationRefreshSummary() {
 const s=pkRealizationState,host=document.getElementById('pkRealSummary');if(!s||!host)return;
 const t=pkRealizationSummary(s.rows,s.pk.nilai_pengajuan);
 host.textContent=`Alokasi transaksi: Rp${pkRealizationMoney(t.allocated)} · Total Realisasi: Rp${pkRealizationMoney(t.total)} · Total PK: Rp${pkRealizationMoney(t.budget)} · Selisih kurang/(lebih): Rp${pkRealizationMoney(t.difference)}`+(t.missing.length?` · ${t.missing.length} baris belum memiliki anggaran atau nominal realisasi. Lengkapi atau keluarkan dari laporan.`:'');
 host.style.color=t.missing.length?'var(--red)':'var(--text)';
}

function pkRealizationAddRow() {
 const s=pkRealizationState;if(!s||s.busy)return;
 s.rows.push({id:'manual-'+crypto.randomUUID(),description:'',amount:null,editable:true,selected:true,pk:null,realization:null,date:today(),reference:'Manual - belum disimpan ke transaksi'});pkRealizationRenderRows();
}

function pkRealizationSelectedDocs(s) {
 const ranks=new Map(s.rows.filter(r=>r.selected).map((r,i)=>[r.orderId,i]));
 return s.docs.filter(d=>d.selected&&(!d.order_id||ranks.has(d.order_id))).slice().sort((a,b)=>(ranks.get(a.order_id)??1e9)-(ranks.get(b.order_id)??1e9)||String(a.created_at).localeCompare(String(b.created_at))||a.file_name.localeCompare(b.file_name));
}

function pkRealizationRenderDocs() {
 const s=pkRealizationState,host=document.getElementById('pkRealDocs');if(!s||!host)return;
 const selectedIds=new Set(s.rows.filter(r=>r.selected).map(r=>r.orderId));
 host.innerHTML=s.docs.map((d,i)=>{const included=!d.order_id||selectedIds.has(d.order_id);return `<label style="display:flex;align-items:center;gap:8px;font-size:14px;overflow-wrap:anywhere;opacity:${included?1:.55}"><input type="checkbox" ${d.selected?'checked':''} ${included?'':'disabled'} onchange="pkRealizationState.docs[${i}].selected=this.checked">${escapeHtml(d.orderNumber)} · ${escapeHtml(d.file_name)}${included?'':' (order tidak dipilih)'}</label>`;}).join('')+(s.docs.length?'':'<div style="font-size:14px;color:var(--text3)">Belum ada lampiran tersimpan pada PK ini.</div>')+s.localFiles.map((f,i)=>`<div style="display:flex;align-items:center;gap:8px;font-size:14px"><span>Tambahan: ${escapeHtml(f.name)}</span><button class="btn btn-sm" onclick="if(!pkRealizationState.busy){pkRealizationState.localFiles.splice(${i},1);pkRealizationRenderDocs()}">Keluarkan</button></div>`).join('');
}

function pkRealizationAddFiles(input) {
 const s=pkRealizationState;if(!s||s.busy)return;
 const files=Array.from(input.files||[]),types=['pdf','jpg','jpeg','png','webp'];
 for(const f of files)if(!types.includes(f.name.split('.').pop().toLowerCase())||!f.size||f.size>10485760){toast(f.name+': gunakan PDF/foto maksimal 10 MB');input.value='';return;}
 for(const f of files)if(!s.localFiles.some(x=>x.name===f.name&&x.size===f.size&&x.lastModified===f.lastModified))s.localFiles.push(f);
 input.value='';pkRealizationRenderDocs();
}

function pkRealizationLoadPdf() {
 if(window.PDFLib)return Promise.resolve(window.PDFLib);
 if(pkRealizationPdfLoader)return pkRealizationPdfLoader;
 pkRealizationPdfLoader=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='vendor/pdf-lib-1.17.1.min.js';script.onload=()=>window.PDFLib?resolve(window.PDFLib):reject(Error('Pustaka PDF tidak tersedia'));script.onerror=()=>{pkRealizationPdfLoader=null;script.remove();reject(Error('Gagal memuat pustaka PDF. Coba kembali.'));};document.head.appendChild(script);});return pkRealizationPdfLoader;
}

// Standard PDF fonts cannot encode every Unicode character. Keep words readable,
// normalize common punctuation, and replace only unsupported individual glyphs.
function pkRealizationPdfText(value,font) {
 return Array.from(String(value??'').replace(/[\u2010-\u2015]/g,'-').replace(/[\u2018\u2019]/g,"'").replace(/[\u201c\u201d]/g,'"').replace(/\u2026/g,'...').replace(/[\r\n\t]/g,' ')).map(c=>{try{font.encodeText(c);return c;}catch{return '?';}}).join('');
}

function pkRealizationWrap(value,font,size,width) {
 const text=pkRealizationPdfText(value,font),lines=[];let line='';
 for(const word of text.split(/\s+/).filter(Boolean)) {
  if(line&&font.widthOfTextAtSize(line+' '+word,size)>width){lines.push(line);line='';}
  for(const char of word){if(line&&font.widthOfTextAtSize(line+char,size)>width){lines.push(line);line='';}line+=char;}
  line+=' ';
 }
 if(line.trim()||!lines.length)lines.push(line.trim());
 return lines.map(x=>x.trim());
}

async function pkRealizationBuildPdf(model,lib) {
 const {PDFDocument,StandardFonts,rgb}=lib,doc=await PDFDocument.create();
 const font=await doc.embedFont(StandardFonts.TimesRoman),bold=await doc.embedFont(StandardFonts.TimesRomanBold);
 const W=595.28,H=841.89,left=35,right=W-35,width=right-left,cols=[left,left+27,left+277,left+342,left+417,right];
 let page,y,pageNo=0;
 const draw=(value,x,yy,size=11,isBold=false)=>page.drawText(pkRealizationPdfText(value,isBold?bold:font),{x,y:yy,size,font:isBold?bold:font,color:rgb(0,0,0)});
 const line=(x1,y1,x2,y2)=>page.drawLine({start:{x:x1,y:y1},end:{x:x2,y:y2},thickness:.6,color:rgb(0,0,0)});
 const fit=(value,x,yy,maxWidth,size=11,isBold=false)=>{const f=isBold?bold:font;let v=pkRealizationPdfText(value,f);while(v&&f.widthOfTextAtSize(v,size)>maxWidth)v=v.slice(0,-1);draw(v,x,yy,size,isBold);};
 const number=(value,col,yy,isBold=false)=>{const t=value===''||value==null?'':pkRealizationMoney(value),f=isBold?bold:font;const available=cols[col+1]-cols[col]-8;let size=10.5;while(size>7&&f.widthOfTextAtSize(t,size)>available)size-=.5;draw(t,cols[col+1]-4-f.widthOfTextAtSize(t,size),yy,size,isBold);};
 function startPage(continuation=false) {
  page=doc.addPage([W,H]);pageNo++;page.drawRectangle({x:29,y:29,width:W-58,height:H-58,borderWidth:1,color:rgb(1,1,1)});
  const title=model.title||'Realisasi PK';draw(title,(W-bold.widthOfTextAtSize(title,14))/2,H-52,14,true);
  draw('No  :',left+2,H-74);fit(model.number,left+39,H-74,245);
  draw('Div :',left+2,H-90);fit(model.division,left+39,H-90,245);
  draw('Tgl :',left+2,H-106);draw(model.dateLabel,left+39,H-106);
  let projectSize=12,projectLines=pkRealizationWrap(model.project,bold,projectSize,width-310);while(projectLines.length>2&&projectSize>7){projectSize-=.5;projectLines=pkRealizationWrap(model.project,bold,projectSize,width-310);}if(projectLines.length>2)throw Error('Nama proyek terlalu panjang untuk header; ringkas nama proyek.');projectLines.forEach((t,i)=>draw(t,left+310,H-74-i*14,projectSize,true));fit('Reff No : '+model.reference,left+310,H-106,width-310,10);
  draw(continuation?'Lanjutan rincian realisasi':'PK = alokasi transaksi; Realisasi = pembayaran - refund; Selisih = PK - realisasi.',left+2,H-124,9);
  y=H-137;
  page.drawRectangle({x:left,y:y-21,width,height:21,borderWidth:.6,color:rgb(1,1,1)});
  ['No','Uraian','PK','Realisasi','Selisih'].forEach((t,i)=>{const x=cols[i]+(cols[i+1]-cols[i]-bold.widthOfTextAtSize(t,11))/2;draw(t,x,y-14,11,true);if(i)line(cols[i],y,cols[i],y-21);});
  y-=21;
 }
 function tableRow(cells,height,idx) {
  line(left,y,right,y);line(left,y-height,right,y-height);cols.forEach(x=>line(x,y,x,y-height));
  draw(String(idx+1),left+7,y-14,10.5);
  cells.forEach((v,i)=>{if(i===0)v.forEach((t,k)=>draw(t,cols[1]+4,y-14-k*12,10.5));else number(v,i+1,y-14);});y-=height;
 }
 startPage();
 model.rows.forEach((r,i)=>{const description=pkRealizationWrap(r.description,font,10.5,cols[2]-cols[1]-8);const height=Math.max(23,description.length*12+10);if(height>H-230)throw Error('Uraian baris '+(i+1)+' terlalu panjang');if(y-height<170)startPage(true);tableRow([description,r.pk,r.amount,(pkRealizationCents(r.pk)-pkRealizationCents(r.amount))/100],height,i);});
 if(!model.rows.length){tableRow([['Belum ada realisasi'],'','',0],24,0);}
 // Keep a useful minimum number of blank rows, as on the supplied form.
 for(let i=0;i<Math.max(0,18-model.rows.length)&&y-22>=235;i++){line(left,y-22,right,y-22);cols.forEach(x=>line(x,y,x,y-22));y-=22;}
 const noteLines=pkRealizationWrap(model.note||'',font,10,width-12);
 const needed=88+(model.note?18+noteLines.length*12:0)+25+18+50;
 if(y-needed<45)startPage(true);
 const summaryTop=y;
 [['Total Alokasi Transaksi',model.allocated],['Total Realisasi',model.total],['Total PK',model.budget],['Selisih kurang/(lebih)',model.difference]].forEach(([label,amount],i)=>{const top=summaryTop-i*22;line(left,top,right,top);line(left,top-22,right,top-22);line(left,top,left,top-22);line(cols[4],top,cols[4],top-22);line(right,top,right,top-22);draw(label,left+10,top-15,11,i===3);number(amount,4,top-15,i===3);});
 y-=88;
 if(model.note){y-=18;noteLines.forEach(t=>{draw(t,left+5,y,10);y-=12;});}
 y-=25;draw(model.city+', '+model.dateLabel,left+2,y);y-=18;draw('Diajukan oleh',left+2,y);draw('Disetujui oleh',right-140,y);
 y-=50;fit('('+model.submittedBy+')',left+2,y,225,11);fit('('+model.approvedBy+')',right-145,y,140,11);
 doc.getPages().forEach((p,i)=>p.drawText('Laporan '+(i+1)+' / '+doc.getPageCount(),{x:right-85,y:16,size:8,font}));
 doc.setTitle('Realisasi PK '+model.number);doc.setSubject(model.project);doc.setCreator('Panel System SAE');
 return doc;
}

async function pkRealizationAppend(doc,file,lib) {
 const name=file.name||file.file_name,ext=name.split('.').pop().toLowerCase();
 const bytes=await file.arrayBuffer();
 if(ext==='pdf') {
  const source=await lib.PDFDocument.load(bytes);if(!source.getPageCount())throw Error('PDF tidak memiliki halaman');
  const pages=await doc.copyPages(source,source.getPageIndices());pages.forEach(p=>doc.addPage(p));return;
 }
 let image;
 if(ext==='jpg'||ext==='jpeg')image=await doc.embedJpg(bytes);
 else if(ext==='png')image=await doc.embedPng(bytes);
 else if(ext==='webp') {
  const blob=new Blob([bytes],{type:'image/webp'}),bitmap=await createImageBitmap(blob),canvas=document.createElement('canvas');
  canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
  image=await doc.embedPng(await (await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))).arrayBuffer());
 }else throw Error('Format lampiran tidak didukung: '+name);
 const page=doc.addPage([595.28,841.89]),scale=Math.min(535.28/image.width,761.89/image.height);
 page.drawImage(image,{x:(595.28-image.width*scale)/2,y:(841.89-image.height*scale)/2,width:image.width*scale,height:image.height*scale});
}

async function exportPKRealization(bundle) {
 const s=pkRealizationState,modal=document.getElementById('pkRealizationReport');if(!s||!modal||s.busy)return;
 const total=pkRealizationSummary(s.rows,s.pk.nilai_pengajuan);
 const invalid=total.rows.findIndex(r=>!r.description.trim()||r.pk!==''&&(!Number.isFinite(Number(r.pk))||Number(r.pk)<0)||r.realization!==''&&(!Number.isFinite(Number(r.realization))||Number(r.realization)<0));
 if(total.missing.length||invalid>=0||!total.rows.length){toast('Lengkapi uraian dan nominal setiap baris yang dipilih.');return;}
 const get=id=>document.getElementById(id).value.trim(),date=get('pkRealDate');
 if(!date||!get('pkRealProject')){toast('Lengkapi tanggal laporan dan proyek.');return;}
 const docs=pkRealizationSelectedDocs(s),local=s.localFiles.slice();
 if(bundle&&!docs.length&&!local.length){toast('Belum ada lampiran yang dipilih. Gunakan PDF Laporan Saja atau tambahkan lampiran.');return;}
 const dateLabel=new Date(date+'T00:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
 const model={...total,rows:total.rows.map(r=>({...r})),number:get('pkRealNo'),division:get('pkRealDiv'),project:get('pkRealProject'),reference:get('pkRealRef'),city:get('pkRealCity'),submittedBy:get('pkRealBy')||'................',approvedBy:get('pkRealApproved')||'................',dateLabel,note:get('pkRealNote')};
 s.busy=true;const status=modal.querySelector('#pkRealStatus');
 modal.querySelectorAll('input,textarea,button,select').forEach(x=>{x.dataset.wasDisabled=x.disabled?'1':'0';x.disabled=true;});
 try {
  status.textContent='Membuat lembar laporan…';const lib=await pkRealizationLoadPdf(),pdf=await pkRealizationBuildPdf(model,lib);
  if(bundle) {
   const seen=new Set();let i=0;
   for(const d of docs) {
    const key=d.bucket+'/'+d.file_path;if(seen.has(key))continue;seen.add(key);i++;
    status.textContent=`Menggabungkan lampiran ${i}/${docs.length+local.length}: ${d.file_name}`;
    try {
     const res=await sb.storage.from(d.bucket).download(d.file_path);if(res.error)throw res.error;
     await pkRealizationAppend(pdf,{name:d.file_name,arrayBuffer:()=>res.data.arrayBuffer()},lib);
    }catch(e){throw Error('Lampiran '+d.file_name+' gagal: '+(e.message||e)+'. Bundle belum dibuat. Perbaiki file atau keluarkan dari pilihan.');}
   }
   for(const f of local){i++;status.textContent=`Menggabungkan lampiran ${i}/${docs.length+local.length}: ${f.name}`;try{await pkRealizationAppend(pdf,f,lib);}catch(e){throw Error('Lampiran '+f.name+' gagal: '+(e.message||e));}}
  }
  const bytes=await pdf.save(),blob=new Blob([bytes],{type:'application/pdf'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  const safe=String(s.pk.no_pk||s.pk.id).replace(/[^a-z0-9_-]/gi,'_');a.href=url;a.download='Realisasi_PK_'+safe+(bundle?'_Bundle':'')+'.pdf';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),120000);
  status.textContent=`PDF siap: ${pdf.getPageCount()} halaman${bundle?' termasuk lampiran':''}.`;toast('PDF realisasi PK berhasil dibuat');
 }catch(e){status.textContent=e.message||String(e);toast('Gagal membuat PDF: '+(e.message||e));}
 finally{s.busy=false;modal.querySelectorAll('[data-was-disabled]').forEach(x=>{x.disabled=x.dataset.wasDisabled==='1';delete x.dataset.wasDisabled;});}
}
