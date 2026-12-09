(() => {
  'use strict';
  const columns = ['No.', 'Project', 'Target Kirim', 'Status', 'Modul', 'Cubicle', 'Trafo', 'Induktor', 'Material', 'Rak Baterai', 'Produksi %'];
  const keys = ['modul','cubicle','trafo','induktor','lokal','rak','produksi'];
  const widths = [48,205,130,120,160,190,170,170,170,170,100];
  const date = value => value ? new Date(value+'T00:00:00Z').toLocaleDateString('id-ID',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}) : '—';
  const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function material(a) {
    if (!a) return '—';
    if (a.status==='ready') return 'Sudah tersedia';
    if (a.forecastEnd) return 'Estimasi '+date(a.forecastEnd);
    const statuses={payment:'Menunggu pembayaran',procurement:'Proses pengadaan',shipping:'Dalam pengiriman',approval:'Menunggu approval',no_po:'Belum PO',no_pk:'Belum PK',na:'Tidak diperlukan',unconfirmed:'Belum dikonfirmasi'};
    return [a.vendor,a.note || statuses[a.status] || a.status].filter(Boolean).join(' · ') || '—';
  }
  function details(plan,po) {
    const acts=plan.activities||[], find=k=>acts.find(a=>a.stdKey===k);
    const trafo=find('trafo'), rack=(po.po_items||[]).filter(i=>/rak baterai/i.test(i.category));
    const base=[material(find('modul')),material(find('cubicle')),material(trafo),find('induktor')?material(find('induktor')):/tanpa induktor/i.test(trafo?.note||'')?'Tidak ada induktor':/induktor/i.test(trafo?.name||'')?material(trafo):'—',material(find('lokal')),rack.length?[...new Set(rack.map(i=>i.item_status||'Belum dikonfirmasi'))].join(', '):'Tidak tercantum di PO','—'];
    return keys.map((k,i)=>plan.settings?.supplyChain?.[k] ?? base[i]);
  }
  function color(v) {
    if (/^sudah tersedia/i.test(v)) return '#dff3e8';
    if (/^estimasi/i.test(v)) return '#e2effc';
    return /belum|menunggu/i.test(v)?'#fff0cf':'#ffffff';
  }
  function download(blob,name) {
    const a=document.createElement('a'),url=URL.createObjectURL(blob);
    a.href=url; a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function report(rows) {
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const width=widths.reduce((a,b)=>a+b,0);
    ctx.font='16px Arial';
    function wrap(text,max) {
      const lines=[''];
      for(const word of String(text).split(/\s+/)){
        let last=lines.length-1;
        if(lines[last] && ctx.measureText(lines[last]+' '+word).width>max){lines.push('');last++;}
        for(const ch of word){if(ctx.measureText(lines[last]+ch).width>max){lines.push('');last++;}lines[last]+=ch;}
        lines[last]+=' ';
      }
      return lines;
    }
    const grid=[columns,...rows].map(row=>row.map((v,i)=>wrap(v,widths[i]-20)));
    const heights=grid.map(row=>Math.max(...row.map(a=>a.length))*22+20);
    canvas.width=(width+40)*1.5;canvas.height=(108+heights.reduce((a,b)=>a+b,0))*1.5;
    ctx.scale(1.5,1.5);ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.fillStyle='#193650';ctx.font='bold 29px Arial';ctx.fillText('Progress Supply Chain',20,40);
    ctx.font='16px Arial';ctx.fillText('SAE  |  '+new Date().toLocaleDateString('id-ID',{timeZone:'Asia/Jakarta'}),20,66);
    let y=84;
    grid.forEach((row,r)=>{let x=20;row.forEach((lines,i)=>{
      ctx.fillStyle=r?color(rows[r-1][i]):'#193650';ctx.fillRect(x,y,widths[i],heights[r]);
      ctx.strokeStyle='#d7e1e8';ctx.strokeRect(x,y,widths[i],heights[r]);
      ctx.fillStyle=r?'#18344a':'white';ctx.font=r?'16px Arial':'bold 16px Arial';
      lines.forEach((line,j)=>ctx.fillText(line,x+8,y+25+j*22));x+=widths[i];
    });y+=heights[r];});
    return canvas;
  }
  async function exportRows(rows,type){
    const filename='Progress_Supply_Chain_SAE';
    if(type==='jpg'){
      const blob=await new Promise(resolve=>report(rows).toBlob(resolve,'image/jpeg',0.95));
      if(!blob)throw Error('Gambar terlalu besar untuk browser ini.');
      download(blob,filename+'.jpg');return;
    }
    if(!window.PDFLib)throw Error('Pustaka PDF belum tersedia. Muat ulang halaman.');
    const pdf=await PDFLib.PDFDocument.create();
    for(let i=0;i<rows.length;i+=8){
      const c=report(rows.slice(i,i+8)),img=await pdf.embedJpg(c.toDataURL('image/jpeg',0.95));
      const page=pdf.addPage([841.89,595.28]),scale=Math.min(810/img.width,563/img.height);
      page.drawImage(img,{x:16,y:579-img.height*scale,width:img.width*scale,height:img.height*scale});
    }
    download(new Blob([await pdf.save()],{type:'application/pdf'}),filename+'.pdf');
  }
  window.renderMPSModule=async function(){
    const main=document.getElementById('mainContent');
    if(!currentUser||!can('po_view')){main.textContent='Akses tidak tersedia.';return;}
    main.innerHTML='<div class="topbar"><button class="btn btn-ghost btn-sm" onclick="openSidebar()">☰</button><div class="page-title">Progress Supply Chain</div></div><div class="page-body"><div id="sc-report">Memuat project…</div></div>';
    const root=main.querySelector('#sc-report'), editable=['owner','admin','direktur'].includes(currentUser.role);
    let records=[],editing=-1,busy=false;
    const values=(rec,i)=>[i+1,rec.label||rec.po.no_project,date(rec.po.tgl_target_kirim),rec.po.status||'—',...details(rec,rec.po).map((v,j)=>j===6&&v!=='—'?v+'%':v)];
    const button=(id,label)=>'<button class="btn btn-ghost btn-sm" data-action="'+id+'">'+label+'</button>';
    function cell(rec,i,v,j) {
      if(!editable || j<4 && j!==1)return escape(v);
      if(j===1)return escape(v)+' '+(editing===i?button('save','Simpan')+button('cancel','Batal'):button('edit-'+i,'Edit'));
      const k=keys[j-4];
      if(editing!==i)return '<button type="button" data-action="edit-'+i+'" data-focus="'+k+'" aria-label="Edit '+escape(columns[j])+'" style="border:0;background:transparent;color:inherit;text-align:left;text-decoration:underline dotted;cursor:pointer">'+escape(v)+'</button>';
      const val=v==='—'?'':j===10?String(v).replace(/%$/,''):v;
      return '<input data-key="'+k+'" data-original="'+escape(val)+'" aria-label="'+escape(columns[j])+'" style="min-width:100px;width:100%;box-sizing:border-box" '+(j===10?'type="number" min="0" max="100" step="any"':'maxlength="500"')+' value="'+escape(val)+'">';
    }
    function render(){
      root.innerHTML='<div style="display:flex;gap:8px;margin-bottom:12px">'+button('refresh','Muat ulang')+(records.length?button('jpg','Unduh JPG')+button('pdf','Unduh PDF'):'')+'</div><div role="status"></div><div style="overflow-x:auto"><table style="border-collapse:collapse;min-width:1150px;width:100%"><thead><tr>'+columns.map(c=>'<th style="padding:10px;background:#193650;color:white">'+c+'</th>').join('')+'</tr></thead><tbody>'+records.map((r,i)=>'<tr>'+values(r,i).map((v,j)=>'<td style="padding:10px;color:#18344a;border:1px solid #d7e1e8;background:'+color(v)+'">'+cell(r,i,v,j)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+(records.length?'':'Belum ada project dalam daftar.')+'<div id="sc-editor"></div>';
    }
    root.onclick=async event=>{
      const action=event.target.closest('[data-action]')?.dataset.action;
      if(!action||busy)return;
      const status=root.querySelector('[role=status]');
      try{
        if(action==='refresh'){if(editing<0||confirm('Tutup edit dan muat ulang?'))window.renderMPSModule();return;}
        if(action==='jpg'||action==='pdf'){busy=true;await exportRows(records.map(values),action);return;}
        if(!editable)return;
        if(action.startsWith('edit-')){
          if(editing>=0&&!confirm('Tutup perubahan yang belum disimpan?'))return;
          editing=Number(action.slice(5));const rec=records[editing];
          const key=event.target.closest('[data-focus]')?.dataset.focus || keys[0];
          render();root.querySelector('[data-key="'+key+'"]')?.focus();return;
        }
        if(action==='cancel'){editing=-1;render();return;}
        if(action==='save'&&editing>=0){
          const rec=records[editing],updates={...rec.settings?.supplyChain};
          for(const el of root.querySelectorAll('[data-key]')){if(!el.reportValidity())return;if(el.value===el.dataset.original)continue;const value=el.value.trim();if(value)updates[el.dataset.key]=value;else delete updates[el.dataset.key];}
          busy=true;
          const {data,error}=await sb.from('mps_plans').update({settings:{...rec.settings,supplyChain:updates},updated_at:new Date().toISOString()}).eq('po_id',rec.po_id).eq('updated_at',rec.updated_at).select('settings,updated_at').maybeSingle();
          if(error||!data)throw Error(error?.message||'Data telah berubah. Muat ulang sebelum menyimpan.');
          Object.assign(rec,data);editing=-1;render();root.querySelector('[role=status]').textContent='Perubahan tersimpan.';
        }
      }catch(e){status.textContent=e.message;}finally{busy=false;}
    };
    try{
      const {data,error}=await sb.from('mps_plans').select('po_id,label,activities,settings,updated_at,po:purchase_orders!inner(no_project,tgl_target_kirim,status,po_items(category,item_status))');
      if(error)throw error;
      records=(data||[]).sort((a,b)=>(a.po.tgl_target_kirim||'9999').localeCompare(b.po.tgl_target_kirim||'9999'));render();
    }catch(e){root.innerHTML='<div role="status">'+escape(e.message)+'</div>'+button('refresh','Coba lagi');}
  };
})();
