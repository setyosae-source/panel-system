const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const code=fs.readFileSync('pk-purchase-documents.js','utf8');
function setup({uploadError=false,insertError=false,committed=false,manage=true}={}) {
 const calls=[];
 const status={textContent:''},select={value:'invoice'},list={innerHTML:'',textContent:''};
 const input={files:[{name:'invoice.pdf',size:128,type:'application/pdf'}],disabled:false,value:'selected',closest:()=>host};
 const host={dataset:{orderId:'order-1'},isConnected:true,querySelector:s=>s.includes('Status')?status:s.includes('List')?list:s.includes('input')?input:select};
 const doc={getElementById:id=>id==='pkPurchaseDocType'?select:id==='pkPurchaseDocuments'?host:null};
 const ctx=vm.createContext({console,Set,Array,Number,Object,Math,String,crypto:{randomUUID:()=> 'doc-1'},document:doc,can:()=>manage,
  _pkProcCurrent:{poId:'po-1',purchase:{orders:[{id:'order-1',order_number:'PO-1'}]}},currentUser:{id:'user-1'},
  escapeHtml:s=>String(s).replaceAll('<','&lt;'),fmtDate:x=>x,toast:x=>calls.push(['toast',x]),logPO:async()=>{},
  sb:{storage:{from:()=>({upload:async(path,file)=>{calls.push(['upload',path]);return {error:uploadError?{message:'upload failed'}:null}},remove:async paths=>{calls.push(['remove',paths]);return {error:null}}})},
   from:()=>({insert:async row=>{calls.push(['insert',row]);return {error:insertError?{message:'lost response'}:null}},select:()=>({eq:()=>({maybeSingle:async()=>({data:committed?{id:'doc-1'}:null,error:null}),order:async()=>({data:[],error:null})})})})}
 });
 vm.runInContext(code,ctx);
 return {ctx,calls,input,status};
}
test('uploads and registers a document against the saved order',async()=>{
 const s=setup();await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.deepEqual(s.calls.filter(x=>x[0]!=='toast').map(x=>x[0]),['upload','insert']);
 const row=s.calls.find(x=>x[0]==='insert')[1];assert.equal(row.order_id,'order-1');assert.equal(row.file_path,'order-1/doc-1.pdf');
 assert.match(s.status.textContent,/1 dokumen tersimpan/);assert.equal(s.input.disabled,false);
});
test('rejects invalid files before any upload',async()=>{
 const s=setup();s.input.files[0].size=10485761;await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.equal(s.calls.some(x=>x[0]==='upload'),false);
});
test('viewer cannot upload',async()=>{
 const s=setup({manage:false});await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);assert.equal(s.calls.length,0);
});
test('failed upload does not insert metadata and restores controls',async()=>{
 const s=setup({uploadError:true});await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.equal(s.calls.some(x=>x[0]==='insert'),false);assert.equal(s.input.disabled,false);assert.match(s.status.textContent,/Gagal/);
});
test('failed metadata registration cleans up unregistered upload',async()=>{
 const s=setup({insertError:true});await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.equal(s.calls.some(x=>x[0]==='remove'),true);assert.match(s.status.textContent,/0 dokumen tersimpan/);
});
test('lost insert response preserves document when server already committed it',async()=>{
 const s=setup({insertError:true,committed:true});await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.equal(s.calls.some(x=>x[0]==='remove'),false);assert.match(s.status.textContent,/1 dokumen tersimpan/);
});
test('multi-file batch keeps successful files when a later file fails',async()=>{
 const s=setup();s.input.files.push({name:'receipt.png',size:24,type:'image/png'});
 let n=0;s.ctx.sb.storage.from=()=>({upload:async()=>({error:++n===2?{message:'failed'}:null})});
 await s.ctx.uploadPKPurchaseDocuments('order-1',s.input);
 assert.equal(s.calls.filter(x=>x[0]==='insert').length,1);assert.match(s.status.textContent,/1 dokumen tersimpan.*receipt.png/);
});
