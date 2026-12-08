/* PK realization: read-only report preparation. Source transactions are never edited. */
let pkRealizationState = null;
let pkRealizationPdfLoader = null;
const pkRealizationMoney = value => Number(value).toLocaleString('id-ID',{minimumFractionDigits:0,maximumFractionDigits:2});
const pkRealizationCents = value => Math.round(Number(value)*100);

function pkRealizationCurrentReport(s=pkRealizationState) {
 const report=pkRealizationGroupReport(s.rows,s.items,s.pk.nilai_pengajuan,s.dispositions);
 report.invoiceRows=pkRealizationInvoiceRows(s.rows,s.invoiceDescriptions);
 return report;
}

async function openPKRealizationReport(pkId,poId) {
 if(!can('pk_procurement_view')){toast('Tidak punya akses Pengadaan PK');return;}
 try {
  const [pkResult,orders,legacy,pkDocs,mappings,dispositions]=await Promise.all([
   sb.from('po_pk').select('*,po_pk_items:po_pk_items!po_pk_items_pk_id_fkey(*),purchase_orders:purchase_orders!po_pk_po_id_fkey1(id,no_po,no_project,customer_name,project_name)').eq('id',pkId).single(),
   pkPurchaseFetchAll(()=>sb.from('pk_purchase_orders').select('*').eq('pk_id',pkId).order('created_at').order('id')),
   pkPurchaseFetchAll(()=>sb.from('po_pk_procurement').select('*').eq('pk_id',pkId).order('id')),
   pkPurchaseFetchAll(()=>sb.from('pk_docs').select('*').eq('pk_id',pkId).order('created_at').order('id')),
   pkPurchaseFetchAll(()=>sb.from('pk_realization_line_mappings').select('*').eq('pk_id',pkId).order('order_id').order('line_no')),
   pkPurchaseFetchAll(()=>sb.from('pk_budget_sources').select('*').eq('pk_id',pkId).order('source_id'))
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
  pkRealizationState={pk,po,orders,events,items:pk.po_pk_items||[],dispositions,rows:pkRealizationPurchaseRows(orders,events,legacy,pk.po_pk_items||[],mappings),docs,localFiles:[],busy:false};
  const s=pkRealizationState;
  closeModal('pkRealizationReport');
  openModal(`<div class="modal" style="width:min(96vw,1100px);max-width:1100px"><div class="modal-header"><div><h2>Laporan Realisasi PK</h2><div style="font-size:14px;color:var(--text3)">${escapeHtml(pk.no_pk||pk.id)} · ${escapeHtml(po.project_name||pk.keperluan||'')}</div></div><button class="btn btn-ghost" onclick="closeModal('pkRealizationReport')">✕</button></div><div class="modal-body">
   <div style="font-size:14px;color:var(--text3)">Format mengikuti contoh Tamarin: satu baris per invoice/vendor, kolom No, Uraian, PK, Realisasi, dan Total. Seperti contoh, kolom PK dan Realisasi pada rincian dikosongkan; nilai pembelian tercantum di Total. Rekap bawah menampilkan Total Realisasi, Total PK dari pengajuan, dan selisih. Nilai beli dihitung setelah diskon, biaya dan pembatalan.</div>
   <div class="form-grid">${[
    ['pkRealNo','No. Laporan',pk.no_pk||pk.id],['pkRealDiv','Divisi',''],['pkRealProject','Proyek',po.project_name||pk.keperluan||''],['pkRealRef','Reff No.',po.no_project||po.no_po||''],['pkRealCity','Kota','Bekasi'],['pkRealBy','Diajukan oleh',currentUser?.full_name||''],['pkRealApproved','Disetujui oleh','']
   ].map(([id,label,val])=>`<div class="form-row"><label for="${id}">${label}</label><input id="${id}" value="${escapeHtml(val)}" maxlength="180"></div>`).join('')}
   <div class="form-row"><label for="pkRealDate">Tanggal laporan</label><input type="date" id="pkRealDate" value="${today()}"></div></div>
   <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><strong>Rincian Invoice / Nota</strong><button class="btn btn-sm" onclick="pkRealizationAddRow()">+ Baris Manual</button></div>
   <div id="pkRealRows" class="table-wrap" style="overflow:auto;max-height:42vh"></div>
   <div id="pkRealSummary" role="status" style="font-size:15px"></div>
   <div style="font-size:14px;color:var(--text3)">${orders.filter(o=>!s.rows.some(r=>r.orderId===o.id)).length} order tanpa barang aktif tidak masuk realisasi. Pembayaran dan refund kas tidak digunakan sebagai nilai beli. Histori lama yang hanya memiliki nilai pembayaran perlu dilengkapi nilai pembeliannya.</div>
   <div class="form-row"><label for="pkRealNote">Catatan laporan (opsional)</label><textarea id="pkRealNote" maxlength="1500" placeholder="Misalnya: realisasi sementara; dokumen yang masih ditunggu..."></textarea></div>
   <strong>Lampiran untuk PDF Bundle</strong><div style="font-size:14px;color:var(--text3)">Urutan lampiran mengikuti urutan invoice pada laporan. Dokumen order yang tidak dipilih tidak ikut bundle. PDF dan foto digabung menjadi satu PDF.</div>
   <div id="pkRealDocs" style="display:grid;gap:7px"></div>
   <div class="form-row"><label for="pkRealLocal">Tambahkan lampiran dari perangkat</label><input type="file" id="pkRealLocal" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" onchange="pkRealizationAddFiles(this)"><small style="font-size:14px">Maksimal 10 MB per file; file tambahan hanya digunakan untuk PDF ini.</small></div>
   <div id="pkRealStatus" role="status" style="font-size:14px;white-space:pre-wrap"></div>
  </div><div class="modal-footer" style="flex-wrap:wrap"><button class="btn" onclick="closeModal('pkRealizationReport')">Tutup</button><button class="btn" data-pk-real-export onclick="exportPKRealization(false)">PDF Laporan Saja</button><button class="btn btn-primary" data-pk-real-export onclick="exportPKRealization(true)">PDF + Lampiran</button></div></div>`,'pkRealizationReport',true);
  pkRealizationRenderRows();pkRealizationRenderDocs();
 }catch(e){toast('Gagal membuka realisasi PK: '+(e.message||e));}
}

function pkRealizationRenderRows() {
 const s=pkRealizationState,host=document.getElementById('pkRealRows');if(!s||!host)return;
 s.report=pkRealizationCurrentReport(s);
 const invoices=pkRealizationInvoiceRows(s.rows,s.invoiceDescriptions,false);
 host.innerHTML=`<table style="min-width:700px;width:100%"><thead><tr><th>Ikut</th><th>No</th><th>Uraian</th><th>PK</th><th>Realisasi</th><th>Total</th></tr></thead><tbody>${invoices.map((r,i)=>`<tr><td><input type="checkbox" aria-label="Sertakan invoice ${i+1}" ${r.selected?'checked':''} onchange="pkRealizationSelectInvoice(${i},this.checked)"></td><td>${i+1}</td><td style="min-width:260px"><input aria-label="Uraian invoice ${i+1}" style="width:100%" maxlength="300" value="${escapeHtml(r.description)}" oninput="pkRealizationDescribeInvoice(${i},this.value)"><small style="display:block;font-size:13px;color:var(--text3)">${escapeHtml(r.date||'')} · ${r.lineIds.length} baris barang/biaya</small></td><td></td><td></td><td style="text-align:right">${r.missing?'Belum lengkap':pkRealizationMoney(r.amount)}${r.editable?`<input type="number" min="0" step=".01" aria-label="Total invoice ${i+1}" value="${r.missing?'':r.amount}" placeholder="Nilai pembelian" onchange="pkRealizationInvoiceAmount(${i},this.value)">`:''}</td></tr>`).join('')}</tbody></table>`;
 pkRealizationRefreshSummary();
}
function pkRealizationSelectInvoice(i,selected) {
 const s=pkRealizationState;if(!s||s.busy)return;
 const invoice=pkRealizationInvoiceRows(s.rows,s.invoiceDescriptions,false)[i];if(!invoice)return;
 s.rows.filter(r=>invoice.lineIds.includes(r.id)).forEach(r=>r.selected=selected);
 pkRealizationRenderRows();pkRealizationRenderDocs();
}
function pkRealizationDescribeInvoice(i,value) {
 const s=pkRealizationState;if(!s||s.busy)return;
 const invoice=pkRealizationInvoiceRows(s.rows,s.invoiceDescriptions,false)[i];if(!invoice)return;
 (s.invoiceDescriptions??={})[invoice.id]=value;
}
function pkRealizationInvoiceAmount(i,value) {
 const s=pkRealizationState;if(!s||s.busy)return;
 const invoice=pkRealizationInvoiceRows(s.rows,s.invoiceDescriptions,false)[i];if(!invoice?.editable)return;
 const r=s.rows.find(r=>r.id===invoice.lineIds[0]);if(r?.editable)r.amount=value===''?null:Number(value);
 pkRealizationRenderRows();
}

function pkRealizationEdit(i,key,value) {
 const s=pkRealizationState;if(!s||s.busy||!s.rows[i])return;
 const r=s.rows[i];if(key==='amount'&&!r.editable)return;
 r[key]=value;
 if(key==='itemId'){r.override=null;r.dirty=true;}
 if(key==='override'){r.override=value===null||value===''?null:Number(value);r.dirty=true;}
 if(key==='description')return;
 pkRealizationRenderRows();if(key==='selected'||key==='vendor')pkRealizationRenderDocs();
}

function pkRealizationRefreshSummary() {
 const s=pkRealizationState,host=document.getElementById('pkRealSummary');if(!s||!host)return;
 const t=s.report=pkRealizationCurrentReport(s);
 host.textContent=`Total Nilai PK: Rp${pkRealizationMoney(t.budget)} · Total Realisasi Pembelian: Rp${pkRealizationMoney(t.total)} · Selisih: Rp${pkRealizationMoney(t.difference)}`+(t.missing.length?' · '+t.missing.length+' barang belum memiliki nilai pembelian. Lengkapi atau keluarkan dari laporan.':'')+(t.errors.length?' · '+t.errors.join(' '):'');
 host.style.color=t.missing.length||t.errors.length?'var(--red)':'var(--text)';
}

function pkRealizationAddRow() {
 const s=pkRealizationState;if(!s||s.busy)return;
 s.rows.push({id:'manual-'+crypto.randomUUID(),vendor:'Vendor manual',description:'',amount:null,editable:true,selected:true,manual:true,itemId:'',override:null,qty:0,unit:'',pk:null,realization:null,date:today(),reference:'Manual - belum disimpan ke transaksi'});pkRealizationRenderRows();
}

async function savePKRealizationMappings() {
 const s=pkRealizationState,btn=document.getElementById('pkRealSaveMappings');if(!s||s.busy||!btn||btn.disabled||!can('pk_procurement_manage'))return;
 const check=pkRealizationCurrentReport(s);if(check.errors.length){toast(check.errors.join(' '));return;}
 const changed=s.rows.filter(r=>r.orderId&&r.dirty);if(!changed.length){toast('Tidak ada perubahan pemetaan yang perlu disimpan');return;}
 const data=changed.map(r=>({pk_id:s.pk.id,order_id:r.orderId,line_no:r.lineNo,mapping_kind:r.itemId==='__outside__'?'outside':r.itemId?'item':'unmapped',pk_item_id:r.itemId&&r.itemId!=='__outside__'?r.itemId:null,line_signature:r.signature,budget_override:r.itemId&&r.itemId!=='__outside__'?r.override:null,reason:'Pemetaan laporan realisasi dikonfirmasi dari form oleh '+currentUser.full_name,updated_by:String(currentUser.id)}));
 btn.disabled=true;
 try{const res=await sb.from('pk_realization_line_mappings').upsert(data,{onConflict:'order_id,line_no'});if(res.error)throw res.error;changed.forEach(r=>{r.dirty=false;r.stale=false;});toast('Pemetaan laporan tersimpan; transaksi pembelian tetap');}catch(e){toast('Gagal menyimpan pemetaan: '+(e.message||e));}finally{btn.disabled=false;}
}

function pkRealizationSelectedDocs(s) {
 const ranks=new Map();for(const r of pkRealizationCurrentReport(s).invoiceRows)if(r.orderId&&!ranks.has(r.orderId))ranks.set(r.orderId,ranks.size);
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
 const number=(value,col,yy,isBold=false)=>{const t=value==null?'--':value===''?'':pkRealizationMoney(value),f=isBold?bold:font;const available=cols[col+1]-cols[col]-8;let size=10.5;while(size>7&&f.widthOfTextAtSize(t,size)>available)size-=.5;draw(t,cols[col+1]-4-f.widthOfTextAtSize(t,size),yy,size,isBold);};
 function startPage(continuation=false) {
  page=doc.addPage([W,H]);pageNo++;page.drawRectangle({x:29,y:29,width:W-58,height:H-58,borderWidth:1,color:rgb(1,1,1)});
  const title=model.title||'Realisasi PK';draw(title,(W-bold.widthOfTextAtSize(title,14))/2,H-52,14,true);
  draw('No  :',left+2,H-74);fit(model.number,left+39,H-74,245);
  draw('Div :',left+2,H-90);fit(model.division,left+39,H-90,245);
  draw('Tgl :',left+2,H-106);draw(model.dateLabel,left+39,H-106);
  let projectSize=12,projectLines=pkRealizationWrap(model.project,bold,projectSize,width-310);while(projectLines.length>2&&projectSize>7){projectSize-=.5;projectLines=pkRealizationWrap(model.project,bold,projectSize,width-310);}if(projectLines.length>2)throw Error('Nama proyek terlalu panjang untuk header; ringkas nama proyek.');projectLines.forEach((t,i)=>draw(t,left+310,H-74-i*14,projectSize,true));fit('Reff No : '+model.reference,left+310,H-106,width-310,10);
  draw(continuation?'Lanjutan rincian realisasi':'',left+2,H-124,9);
  y=H-119;
  page.drawRectangle({x:left,y:y-21,width,height:21,borderWidth:.6,color:rgb(1,1,1)});
  ['No','Uraian','PK','Realisasi','Total'].forEach((t,i)=>{const x=cols[i]+(cols[i+1]-cols[i]-bold.widthOfTextAtSize(t,11))/2;draw(t,x,y-14,11,true);if(i)line(cols[i],y,cols[i],y-21);});
  y-=21;
 }
 function tableRow(cells,height,idx) {
  line(left,y,right,y);line(left,y-height,right,y-height);cols.forEach(x=>line(x,y,x,y-height));
  draw(String(idx),left+4,y-14,9.5);
  cells.forEach((v,i)=>{if(i===0)v.forEach((t,k)=>draw(t,cols[1]+4,y-14-k*12,10.5));else number(v,i+1,y-14);});y-=height;
 }
 startPage();
 const invoices=model.invoiceRows||pkRealizationInvoiceRows(model.purchaseRows||model.rows||[]);
 invoices.forEach((r,i)=>{
  const description=pkRealizationWrap(r.description,font,10.5,cols[2]-cols[1]-8),height=Math.max(19,description.length*12+7);
  if(height>H-255)throw Error('Uraian invoice terlalu panjang; ringkas uraian pada form.');
  if(y-height<65)startPage(true);
  tableRow([description,'','',r.amount],height,i+1);
 });
 const noteLines=pkRealizationWrap(model.note||'',font,10,width-12);
 const needed=66+(model.note?18+noteLines.length*12:0)+25+18+50;
 if(y-needed<45)startPage(true);
 const summaryTop=y;
 [['Total Realisasi',model.total],['Total PK',model.budget],['Selisih kurang/(lebih)',model.difference]].forEach(([label,amount],i)=>{const top=summaryTop-i*22;line(left,top,right,top);line(left,top-22,right,top-22);line(left,top,left,top-22);line(cols[4],top,cols[4],top-22);line(right,top,right,top-22);draw(label,left+155,top-15,11,i===2);number(amount,4,top-15,i===2);});
 y-=66;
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
 const total=pkRealizationCurrentReport(s);
 const invalid=total.invoiceRows.findIndex(r=>!r.description.trim());
 if(total.errors.length){toast(total.errors.join(' '));return;}
 if(total.missing.length||invalid>=0||!total.rows.length){toast('Lengkapi uraian dan nominal setiap baris yang dipilih.');return;}
 const get=id=>document.getElementById(id).value.trim(),date=get('pkRealDate');
 if(!date||!get('pkRealProject')){toast('Lengkapi tanggal laporan dan proyek.');return;}
 const docs=pkRealizationSelectedDocs(s),local=s.localFiles.slice();
 if(bundle&&!docs.length&&!local.length){toast('Belum ada lampiran yang dipilih. Gunakan PDF Laporan Saja atau tambahkan lampiran.');return;}
 const dateLabel=new Date(date+'T00:00:00').toLocaleDateString('id-ID',{day:'numeric',month:'long',year:'numeric'});
 const model={...total,invoiceRows:total.invoiceRows.map(r=>({...r})),items:s.items,rows:total.rows.map(r=>({...r})),groups:total.groups.map(g=>({...g,rows:g.rows.map(r=>({...r}))})),number:get('pkRealNo'),division:get('pkRealDiv'),project:get('pkRealProject'),reference:get('pkRealRef'),city:get('pkRealCity'),submittedBy:get('pkRealBy')||'................',approvedBy:get('pkRealApproved')||'................',dateLabel,note:[get('pkRealNote'),s.rows.some(r=>!r.selected)?'Sebagian invoice sengaja dikeluarkan dari laporan ini.':''].filter(Boolean).join(' ')};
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
