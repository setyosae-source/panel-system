const {JSDOM}=require('jsdom'),fs=require('fs'),path=require('path'),assert=require('assert');
const dom=new JSDOM(fs.readFileSync(path.join(__dirname,'..','training.html'),'utf8'),{url:'https://sae-energy.site/training.html?code=QAONLY',runScripts:'outside-only'});
const w=dom.window,$=id=>w.document.getElementById(id);let calls=[];
w.eval(fs.readFileSync(path.join(__dirname,'..','training-roster.js'),'utf8'));
$('joinCode').value='QAONLY';
w.TrainingRoster.init({api:async(a,p)=>{calls.push([a,p]);if(p.join_code!=='QAONLY')throw new Error('Kode bergabung tidak sesuai');return {participant_roster:[{id:'existing-id',name:'QA Existing','department':'Engineering'}]};}});
(async()=>{
 await new Promise(r=>setImmediate(r));assert.equal($('participantSelect').options.length,3);assert.equal(calls[0][0],'roster');assert.throws(()=>w.TrainingRoster.registration());
 $('participantSelect').value='existing-id';$('participantSelect').dispatchEvent(new w.Event('change'));
 assert.equal($('department').value,'Engineering');assert($('department').readOnly);assert($('name').disabled);assert($('newParticipantFields').hidden);
 assert.equal(w.TrainingRoster.registration().participant_id,'existing-id');
 $('participantSelect').value='new';$('participantSelect').dispatchEvent(new w.Event('change'));
 assert(!$('newParticipantFields').hidden);assert(!$('name').disabled);assert(!$('department').readOnly);assert.equal($('department').value,'');
 $('name').value='QA New';$('department').value='Utility';assert.equal(w.TrainingRoster.registration().name,'QA New');assert(!w.TrainingRoster.registration().participant_id);
 $('joinCode').value='WRONG';$('joinCode').dispatchEvent(new w.Event('input'));assert.throws(()=>w.TrainingRoster.registration());$('joinCode').dispatchEvent(new w.Event('blur'));await new Promise(r=>setImmediate(r));assert($('participantSelect').disabled);assert($('rosterStatus').textContent.includes('Kode'));
 console.log('PASS: roster selection, department autofill/read-only, new participant fields, ID payload, code gate, no registration side effects');w.close();
})();
