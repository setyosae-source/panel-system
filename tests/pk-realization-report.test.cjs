const {test}=require('node:test');const assert=require('node:assert/strict');const vm=require('node:vm');const fs=require('node:fs');
const c=vm.createContext({console,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Blob,setTimeout});
vm.runInContext(fs.readFileSync('vendor/pdf-lib-1.17.1.min.js','utf8'),c);
const lib=c.PDFLib;
vm.runInContext(fs.readFileSync('pk-realization-report.js','utf8'),c);
function model(rows){const t=c.pkRealizationSummary(rows,1000);return {...t,number:'PK-TEST',division:'Pabrikasi',project:'PROJECT TEST',reference:'REF-1',dateLabel:'8 Desember 2026',city:'Bekasi',submittedBy:'Pengaju',approvedBy:'Penyetuju',note:''};}
const order={id:'one',supplier:'Supplier',order_number:'08122026-001',order_date:'2026-12-08',total:100};
test('compares active allocated budget with actual net payment after refund',()=>{
 const rows=c.pkRealizationRows([order],[{order_id:'one',kind:'payment',amount:100},{order_id:'one',kind:'cancellation',amount:30},{order_id:'one',kind:'refund',amount:10}],[],[]);
 assert.equal(rows[0].pk,70);assert.equal(rows[0].amount,90);const t=c.pkRealizationSummary(rows,1000);assert.equal(t.total,90);assert.equal(t.difference,910);
});
test('unpaid orders have allocated budget and zero realization',()=>{const r=c.pkRealizationRows([order],[],[],[]);assert.equal(r.length,1);assert.equal(r[0].pk,100);assert.equal(r[0].amount,0);});
test('cancelled empty orders are excluded; pending refunds remain visible',()=>{
 assert.equal(c.pkRealizationRows([{...order,cancelled_at:'now'}],[],[],[]).length,0);
 const r=c.pkRealizationRows([{...order,cancelled_at:'now'}],[{order_id:'one',kind:'payment',amount:100}],[],[]);assert.equal(r[0].pk,0);assert.equal(r[0].amount,100);
});
test('missing legacy actual amounts are flagged instead of converted to zero',()=>{const r=c.pkRealizationRows([],[],[{id:1,pk_item_id:'x',paid_at:'2026-12-08'}],[{id:'x',subtotal:200}]);assert.equal(r[0].amount,null);assert.equal(c.pkRealizationSummary(r,1000).missing.length,1);});
test('cent arithmetic stays exact and deselected rows are excluded',()=>{const t=c.pkRealizationSummary([{selected:true,amount:.1,pk:.1},{selected:true,amount:.2,pk:.2},{selected:false,amount:999,pk:999}],1);assert.equal(t.total,.3);assert.equal(t.difference,.7);});
test('attachments follow report order and skip deselected order docs',()=>{const ds=c.pkRealizationSelectedDocs({rows:[{selected:true,orderId:'b'},{selected:true,orderId:'a'},{selected:false,orderId:'c'}],docs:[{selected:true,order_id:'a',file_name:'a.pdf'},{selected:true,order_id:'c',file_name:'c.pdf'},{selected:true,order_id:'b',file_name:'b.pdf'}]});assert.equal(ds.map(d=>d.file_name).join(','),'b.pdf,a.pdf');});
test('small report is one A4 sheet and appending a PDF preserves all pages',async()=>{const r=c.pkRealizationRows([order],[{order_id:'one',kind:'payment',amount:50}],[],[]);const pdf=await c.pkRealizationBuildPdf(model(r),lib);assert.equal(pdf.getPageCount(),1);const source=await lib.PDFDocument.create();source.addPage();source.addPage();const bytes=await source.save();await c.pkRealizationAppend(pdf,{name:'invoice.pdf',arrayBuffer:async()=>bytes},lib);assert.equal(pdf.getPageCount(),3);});
test('long report paginates and handles Unicode without crashing',async()=>{const r=Array.from({length:70},(_,i)=>({selected:true,description:'Material – contoh “catatan” 汉字 '+i,amount:10,pk:12}));const pdf=await c.pkRealizationBuildPdf(model(r),lib);assert.ok(pdf.getPageCount()>2);const bytes=await pdf.save();assert.ok(bytes.length>1000);});
test('broken PDF fails instead of silently omitting attachment',async()=>{const pdf=await lib.PDFDocument.create();await assert.rejects(()=>c.pkRealizationAppend(pdf,{name:'bad.pdf',arrayBuffer:async()=>new Uint8Array([1,2,3])},lib));});
