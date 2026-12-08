/* Report classification is deliberately independent of funding-source allocation. */
function pkRealizationLineSignature(l) {
 return [String(l.name||''),Number(l.qty||0),String(l.unit||''),Number(l.unit_price||0),Number(l.shipping||0),Number(l.discount||0),l.original_id||null];
}
function pkRealizationItemBudget(item) {
 const subtotal=Number(item.subtotal);return Math.round((Number.isFinite(subtotal)&&subtotal!==0?subtotal:Number(item.qty_pk||0)*Number(item.unit_price||0))*100);
}
function pkRealizationSplitCents(total,weights) {
 if(!weights.length)return [];
 let sum=weights.reduce((n,w)=>n+Math.max(0,Number(w)||0),0);
 if(!sum){weights=weights.map(()=>1);sum=weights.length;}
 const exact=weights.map(w=>total*Math.max(0,Number(w)||0)/sum),result=exact.map(Math.floor);
 const rank=exact.map((n,i)=>({i,f:n-result[i]})).sort((a,b)=>b.f-a.f||a.i-b.i);
 const remaining=total-result.reduce((n,v)=>n+v,0);
 for(let i=0;i<remaining;i++)result[rank[i%rank.length].i]++;
 return result;
}
function pkRealizationPurchaseRows(orders,events,legacy,items,mappings=[]) {
 const rows=[],byItem=new Map(items.map(i=>[String(i.id),i])),saved=new Map(mappings.map(m=>[m.order_id+':'+m.line_no,m]));
 for(const o of orders) {
  (o.lines||[]).forEach((l,index)=>{
   const no=index+1,ev=events.filter(e=>e.order_id===o.id&&Number(e.line_no)===no&&e.kind==='cancellation');
   const original=Math.round((Number(l.qty)*Number(l.unit_price)+Number(l.shipping||0)-Number(l.discount||0))*100);
   const cancelled=ev.reduce((n,e)=>n+Math.round(Number(e.amount||0)*100),0);
   const amount=o.cancelled_at?0:Math.max(0,original-cancelled)/100;
   const qty=o.cancelled_at?0:Math.max(0,Number(l.qty)-ev.reduce((n,e)=>n+Number(e.qty||0),0));
   if(amount===0&&qty===0)return;
   const signature=pkRealizationLineSignature(l),m=saved.get(o.id+':'+no),valid=m&&JSON.stringify(m.line_signature)===JSON.stringify(signature);
   let itemId=byItem.has(String(l.original_id))?String(l.original_id):'';
   if(valid)itemId=m.mapping_kind==='outside'?'__outside__':m.mapping_kind==='item'&&byItem.has(String(m.pk_item_id))?String(m.pk_item_id):'';
   rows.push({id:o.id+':'+no,orderId:o.id,lineNo:no,signature,vendor:o.supplier||'Vendor belum diisi',description:l.name||'Barang belum bernama',date:o.order_date,reference:o.order_number,qty,unit:l.unit||'',originalId:l.original_id||null,itemId,amount,selected:true,editable:false,override:valid&&m.budget_override!=null?Number(m.budget_override):null,stale:!!m&&!valid,pk:null,realization:amount});
  });
 }
 for(const r of legacy) {
  if(!r.ordered_at&&!r.paid_at&&(!r.status||r.status==='Belum Dibeli'))continue;
  const item=byItem.get(String(r.pk_item_id));
  // The historical payment amount may be a DP. It cannot establish purchase cost.
  rows.push({id:'legacy-'+r.id,vendor:r.supplier||'Vendor histori belum diisi',description:item?.component_name||'Material histori lama',date:r.ordered_at||r.paid_at||'',reference:r.order_reference||'Histori lama - nilai beli perlu diisi',qty:Number(r.qty_ordered||0),unit:item?.unit||'',originalId:item?.id||null,itemId:item?.id||'',amount:null,selected:true,editable:true,override:null,pk:null,realization:null,legacy:true});
 }
 return rows.sort((a,b)=>String(a.vendor).localeCompare(String(b.vendor),'id')||String(a.date).localeCompare(String(b.date))||String(a.reference).localeCompare(String(b.reference))||(Number(a.lineNo||0)-Number(b.lineNo||0))||String(a.id).localeCompare(String(b.id)));
}

function pkRealizationGroupReport(rows,items,budget,dispositions=[]) {
 const cents=n=>Math.round(Number(n||0)*100),chosen=rows.filter(r=>r.selected),unrealized=[],errors=[],byItem=new Map(items.map(i=>[String(i.id),i]));
 chosen.forEach(r=>{r.pk=r.itemId==='__outside__'?0:null;r.unmapped=!r.itemId||!byItem.has(String(r.itemId))&&r.itemId!=='__outside__';r.realization=r.amount;});
 for(const item of items) {
  const id=String(item.id),cap=pkRealizationItemBudget(item),mapped=chosen.filter(r=>String(r.itemId)===id);
  const fixed=mapped.filter(r=>r.override!==null&&r.override!==''&&r.override!==undefined);
  const automatic=mapped.filter(r=>!fixed.includes(r));
  const fixedTotal=fixed.reduce((n,r)=>n+cents(r.override),0);
  if(fixed.some(r=>!Number.isFinite(Number(r.override))||Number(r.override)<0)||fixedTotal>cap)errors.push('Pembagian PK '+item.component_name+' melebihi anggaran atau tidak valid.');
  fixed.forEach(r=>r.pk=cents(r.override)/100);
  const comparable=mapped.length&&mapped.every(r=>String(r.originalId)===id&&String(r.unit).toLowerCase()===String(item.unit).toLowerCase())&&!['pax','lot','set','paket'].includes(String(item.unit).toLowerCase());
  const coverage=comparable&&Number(item.qty_pk)>0?Math.min(1,mapped.reduce((n,r)=>n+Number(r.qty||0),0)/Number(item.qty_pk)):1;
  const target=Math.min(cap,Math.max(fixedTotal,Math.round(cap*coverage)));
  const autoTotal=automatic.length?Math.max(0,target-fixedTotal):0;
  const split=pkRealizationSplitCents(autoTotal,automatic.map(r=>comparable?Number(r.qty||0):cents(r.amount)));
  automatic.forEach((r,i)=>r.pk=split[i]/100);
  const used=fixedTotal+autoTotal,remaining=Math.max(0,cap-used);
  if(remaining>0||!mapped.length) {
   const disposition=dispositions.find(d=>String(d.source_id)===id)?.disposition;
   const note=({cancelled:'Tidak jadi dibeli',stock:'Menggunakan stok',replaced:'Diganti material lain'})[disposition]||(!mapped.length?'Belum dibeli / belum dipetakan':'Sisa qty / anggaran belum dibagikan');
   unrealized.push({id:'unrealized:'+id,description:item.component_name,pk:remaining/100,amount:0,realization:0,itemId:id,reference:note,virtual:true,selected:true});
  }
 }
 const baseline=items.reduce((n,i)=>n+pkRealizationItemBudget(i),0),gap=cents(budget)-baseline;
 if(gap>0)unrealized.push({id:'unitemized',description:'Anggaran pengajuan belum dirinci',pk:gap/100,amount:0,realization:0,reference:'Perlu melengkapi rincian item PK',virtual:true,selected:true});
 if(gap<0)errors.push('Jumlah rincian item PK melebihi nominal pengajuan. Periksa baseline PK.');
 const groups=[];
 for(const r of chosen) {
  let g=groups.find(g=>g.vendor===r.vendor);if(!g){g={vendor:r.vendor||'Vendor belum diisi',rows:[]};groups.push(g);}g.rows.push(r);
 }
 groups.sort((a,b)=>a.vendor.localeCompare(b.vendor,'id'));
 if(unrealized.length)groups.push({vendor:'Belum direalisasikan / anggaran belum dibagikan',rows:unrealized,virtual:true});
 groups.forEach(g=>{g.pk=g.rows.reduce((n,r)=>n+(r.pk==null?0:cents(r.pk)),0)/100;g.amount=g.rows.reduce((n,r)=>n+(r.amount==null?0:cents(r.amount)),0)/100;g.unmapped=g.rows.filter(r=>r.unmapped).length;g.missing=g.rows.filter(r=>r.amount==null||r.amount===''||!Number.isFinite(Number(r.amount))||Number(r.amount)<0).length;g.difference=(cents(g.pk)-cents(g.amount))/100;});
 const allRows=groups.flatMap(g=>g.rows),missing=chosen.filter(r=>r.amount==null||r.amount===''||!Number.isFinite(Number(r.amount))||Number(r.amount)<0),unmapped=chosen.filter(r=>r.unmapped),total=chosen.reduce((n,r)=>n+(missing.includes(r)?0:cents(r.amount)),0)/100;
 return {groups,rows:allRows,purchaseRows:chosen,missing,unmapped,errors,total,budget:Number(budget||0),allocated:allRows.reduce((n,r)=>n+(r.pk==null?0:cents(r.pk)),0)/100,difference:(cents(budget)-cents(total))/100};
}
