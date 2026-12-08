// Attachments belong to a saved purchase order; uploading never changes its budget or payment status.
const PK_PURCHASE_DOC_TYPES = {invoice:'Invoice',receipt:'Struk / Nota',payment:'Bukti Pembayaran',delivery:'Surat Jalan',other:'Dokumen Lain'};
const PK_PURCHASE_DOC_MIMES = {pdf:'application/pdf',jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp'};
const pkPurchaseDocUploads = new Set();

function pkPurchaseDocumentsHtml(orderId) {
 const manage=can('pk_procurement_manage'),busy=pkPurchaseDocUploads.has(orderId);
 return `<section id="pkPurchaseDocuments" data-order-id="${orderId}" style="border:1px solid var(--border);border-radius:8px;padding:12px;display:grid;gap:12px">
 <strong>Dokumen Pembelian</strong>
 ${manage?`<div class="form-row"><label for="pkPurchaseDocType">Jenis Dokumen</label><select id="pkPurchaseDocType" ${busy?'disabled':''}>${Object.entries(PK_PURCHASE_DOC_TYPES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
 <div class="form-row"><label for="pkPurchaseDocFiles">Upload invoice, struk, atau bukti lainnya</label><input type="file" id="pkPurchaseDocFiles" accept=".pdf,.jpg,.jpeg,.png,.webp" multiple ${busy?'disabled':''} onchange="uploadPKPurchaseDocuments('${orderId}',this)"><div style="font-size:14px;color:var(--text3)">PDF, JPG, PNG, atau WEBP · maksimal 10 MB per file · bisa beberapa file.</div></div>`:''}
 <div id="pkPurchaseDocStatus" role="status" style="font-size:14px;color:var(--text3)">${busy?'Upload sedang berjalan…':''}</div>
 <div id="pkPurchaseDocList" style="display:grid;gap:8px">Memuat dokumen…</div></section>`;
}

async function loadPKPurchaseDocuments(orderId) {
 const host=document.getElementById('pkPurchaseDocuments');
 if(!host||host.dataset.orderId!==orderId)return;
 const list=host.querySelector('#pkPurchaseDocList');
 try {
  const {data,error}=await sb.from('pk_purchase_documents').select('id,document_type,file_name,file_size,created_at').eq('order_id',orderId).order('created_at',{ascending:false});
  if(error)throw error;
  if(!host.isConnected)return;
  list.innerHTML=(data||[]).map(d=>`<div style="border:1px solid var(--border);border-radius:6px;padding:10px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div style="min-width:0;overflow-wrap:anywhere"><strong>${escapeHtml(d.file_name)}</strong><div style="font-size:14px;color:var(--text3)">${escapeHtml(PK_PURCHASE_DOC_TYPES[d.document_type]||'Dokumen')} · ${d.file_size>=1048576?(d.file_size/1048576).toFixed(1)+' MB':Math.ceil(d.file_size/1024)+' KB'} · ${fmtDate(d.created_at)}</div></div><button type="button" class="btn btn-sm" onclick="openPKPurchaseDocument('${d.id}',this)">Buka / Unduh</button></div>`).join('')||'<div style="font-size:14px;color:var(--text3)">Belum ada dokumen pembelian.</div>';
 } catch(e) {
  if(!host.isConnected)return;
  list.textContent='Gagal memuat dokumen: '+(e.message||e);
  const retry=document.createElement('button');retry.type='button';retry.className='btn btn-sm';retry.textContent='Coba Lagi';retry.onclick=()=>loadPKPurchaseDocuments(orderId);list.appendChild(retry);
 }
}

async function uploadPKPurchaseDocuments(orderId,input) {
 const files=Array.from(input.files||[]),st=_pkProcCurrent;
 if(!files.length||!can('pk_procurement_manage')||!st?.purchase?.orders.some(o=>o.id===orderId)||pkPurchaseDocUploads.has(orderId))return;
 const type=document.getElementById('pkPurchaseDocType')?.value;
 if(!PK_PURCHASE_DOC_TYPES[type])return;
 for(const f of files) {
  const mime=PK_PURCHASE_DOC_MIMES[f.name.split('.').pop().toLowerCase()];
  if(!mime||!f.size||f.size>10485760||f.name.length>255||(f.type&&f.type!==mime)) {
   toast(f.name+': gunakan PDF/JPG/PNG/WEBP, maksimal 10 MB per file.');input.value='';return;
  }
 }
 const order=st.purchase.orders.find(o=>o.id===orderId),poId=st.poId;
 const host=input.closest('section'),status=host.querySelector('#pkPurchaseDocStatus'),select=host.querySelector('select');
 pkPurchaseDocUploads.add(orderId);input.disabled=true;select.disabled=true;
 let saved=0;const failures=[];
 try {
  for(const [i,f] of files.entries()) {
   status.textContent=`Mengunggah ${i+1}/${files.length}: ${f.name}`;
   const id=crypto.randomUUID(),mime=PK_PURCHASE_DOC_MIMES[f.name.split('.').pop().toLowerCase()];
   const ext={'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[mime];
   const path=orderId+'/'+id+'.'+ext;
   let uploaded=false,registered=false;
   try {
    const up=await sb.storage.from('pk-purchase-docs').upload(path,f,{contentType:mime,upsert:false});
    if(up.error)throw up.error;
    uploaded=true;
    const row={id,order_id:orderId,document_type:type,file_name:f.name,file_path:path,file_size:f.size,mime_type:mime,created_by:String(currentUser.id)};
    const res=await sb.from('pk_purchase_documents').insert(row);
    if(res.error)throw res.error;
    registered=true;saved++;
   } catch(e) {
    // A lost response may follow a committed insert. Verify before removing an orphan.
    if(uploaded&&!registered) {
     try {
      const check=await sb.from('pk_purchase_documents').select('id').eq('id',id).maybeSingle();
      if(check.data){registered=true;saved++;}
      else if(!check.error) {
       const cleanup=await sb.storage.from('pk-purchase-docs').remove([path]);
       if(cleanup.error)console.warn('Pembersihan file tertunda:',cleanup.error.message);
      }
     } catch(checkError){console.warn('Verifikasi dokumen tertunda:',checkError.message);}
    }
    if(!registered)failures.push(f.name+': '+(e.message||e));
   }
  }
  if(saved) {
   try{await logPO(poId,'Dokumen Pembelian PK',order.order_number+' · '+saved+' dokumen');}catch(e){console.warn('Log dokumen:',e.message);}
  }
 } finally {
  pkPurchaseDocUploads.delete(orderId);input.disabled=false;select.disabled=false;input.value='';
  // Use the current panel if the order was closed and reopened during upload.
  const active=document.getElementById('pkPurchaseDocuments');
  if(active?.dataset.orderId===orderId) {
   active.querySelector('input[type="file"]').disabled=false;active.querySelector('select').disabled=false;
   active.querySelector('#pkPurchaseDocStatus').textContent=saved+' dokumen tersimpan.'+(failures.length?' Gagal: '+failures.join(' · ')+'. Pilih ulang file yang gagal.':'');
   await loadPKPurchaseDocuments(orderId);
  }
  toast(saved+' dokumen tersimpan'+(failures.length?' · '+failures.length+' gagal':''));
 }
}

async function openPKPurchaseDocument(id,button) {
 if(button.disabled)return;button.disabled=true;
 try {
  const {data:d,error}=await sb.from('pk_purchase_documents').select('file_path,file_name,mime_type').eq('id',id).single();
  if(error)throw error;
  const signed=await sb.storage.from('pk-purchase-docs').createSignedUrl(d.file_path,300);
  if(signed.error)throw signed.error;
  const url=signed.data.signedUrl,body=document.getElementById('dvBody');
  document.getElementById('dvFileName').textContent=d.file_name;
  const download=document.getElementById('dvDownload');download.href=url;download.download=d.file_name;
  body.replaceChildren();
  const preview=document.createElement(d.mime_type==='application/pdf'?'iframe':'img');
  preview.className=d.mime_type==='application/pdf'?'doc-viewer-frame':'doc-viewer-img';
  preview.src=url;preview.setAttribute('title',d.file_name);if(preview.tagName==='IMG')preview.alt=d.file_name;
  body.appendChild(preview);document.getElementById('docViewer').style.display='flex';
 } catch(e){toast('Gagal membuka dokumen: '+(e.message||e));}
 finally{button.disabled=false;}
}
