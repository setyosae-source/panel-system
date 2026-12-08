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
 const cents=n=>Math.round(Number(n||0)*100),chosen=rows.filter(r=>r.selected),errors=[],byItem=new Map(items.map(i=>[String(i.id),i]));
 const missing=chosen.filter(r=>r.amount==null||r.amount===''||!Number.isFinite(Number(r.amount))||Number(r.amount)<0);
 chosen.forEach(r=>{r.pk=null;r.unmapped=!r.itemId||!byItem.has(String(r.itemId))&&r.itemId!=='__outside__';r.realization=r.amount;});
 const groups=[];
 const makeGroup=(label,pk,detail,extra={})=>{
  const amount=detail.reduce((n,r)=>n+(missing.includes(r)?0:cents(r.amount)),0)/100;
  return {label,vendor:label,pk,amount,rows:detail,missing:detail.filter(r=>missing.includes(r)).length,unmapped:detail.filter(r=>r.unmapped).length,difference:pk==null?null:(cents(pk)-cents(amount))/100,...extra};
 };
 for(const item of items) {
  const id=String(item.id),mapped=chosen.filter(r=>String(r.itemId)===id);
  const disposition=dispositions.find(d=>String(d.source_id)===id)?.disposition;
  const note=({cancelled:'Tidak jadi dibeli',stock:'Menggunakan stok',replaced:'Diganti material lain'})[disposition]||'Belum dibeli / belum dipetakan';
  const detail=mapped.length?mapped:[{id:'unrealized:'+id,description:note,vendor:'',pk:null,amount:0,realization:0,itemId:id,reference:'',virtual:true,selected:true}];
  groups.push(makeGroup(item.component_name,pkRealizationItemBudget(item)/100,detail,{itemId:id,unrealized:!mapped.length}));
 }
 const baseline=items.reduce((n,i)=>n+pkRealizationItemBudget(i),0),gap=cents(budget)-baseline;
 if(gap>0)groups.push(makeGroup('Anggaran pengajuan belum dirinci',gap/100,[{id:'unitemized',description:'Perlu melengkapi rincian item PK',vendor:'',pk:null,amount:0,virtual:true,selected:true}],{unrealized:true}));
 if(gap<0)errors.push('Jumlah rincian item PK melebihi nominal pengajuan. Periksa baseline PK.');
 const outside=chosen.filter(r=>r.itemId==='__outside__'),unmapped=chosen.filter(r=>r.unmapped);
 if(outside.length)groups.push(makeGroup('Tambahan di luar pengajuan PK',0,outside));
 if(unmapped.length)groups.push(makeGroup('Belum dipetakan ke item PK',null,unmapped));
 const allRows=groups.flatMap(g=>g.rows),total=chosen.reduce((n,r)=>n+(missing.includes(r)?0:cents(r.amount)),0)/100;
 return {groups,rows:allRows,purchaseRows:chosen,missing,unmapped,errors,total,budget:Number(budget||0),allocated:groups.reduce((n,g)=>n+cents(g.pk),0)/100,difference:(cents(budget)-cents(total))/100};
}

// Tamarin statement: one row per invoice, preserving purchase cost independently of cash payments.
function pkRealizationInvoiceRows(rows,descriptions={},selectedOnly=true) {
 const groups=[];
 for(const r of rows) {
  if(r.virtual||selectedOnly&&!r.selected)continue;
  const id=r.orderId||r.id;
  let g=groups.find(g=>g.id===id);
  if(!g){g={id,orderId:r.orderId||null,vendor:r.vendor||'',date:r.date||'',reference:r.reference||'',lineIds:[],amount:0,missing:0,selected:false,editable:false,description:''};groups.push(g);}
  g.lineIds.push(r.id);g.selected=g.selected||!!r.selected;
  if(r.amount==null||r.amount===''||!Number.isFinite(Number(r.amount))||Number(r.amount)<0)g.missing++;
  else g.amount+=Math.round(Number(r.amount)*100);
  g.editable=g.lineIds.length===1&&!!r.editable;
 }
 groups.sort((a,b)=>String(a.date).localeCompare(String(b.date))||String(a.reference).localeCompare(String(b.reference))||a.id.localeCompare(b.id));
 return groups.map(g=>({...g,amount:g.amount/100,description:descriptions?.[g.id]??(g.vendor+(g.orderId&&g.reference?' / '+g.reference:''))}));
}
