/* The selected database ID, rather than typed spelling, owns attendance/results. */
window.TrainingRoster=(()=>{
 'use strict';
 const $=id=>document.getElementById(id);
 let api,rows=[],loadedCode='',version=0,timer;
 function choose(){
  const value=$('participantSelect').value,isNew=value==='new',p=rows.find(p=>p.id===value);
  $('newParticipantFields').hidden=!isNew;$('name').disabled=!isNew;
  $('department').readOnly=!isNew;
  $('name').value=p?.name||'';$('department').value=p?.department||'';
 }
 async function load(){
  const code=$('joinCode').value.trim().toUpperCase();if(code===loadedCode)return;
  const request=++version;rows=[];$('participantSelect').disabled=true;$('rosterStatus').textContent='';
  if(!code){$('participantSelect').replaceChildren(new Option('Isi kode bergabung terlebih dahulu',''));choose();return;}
  try{
   const result=await api('roster',{join_code:code});if(request!==version)return;
   rows=result.participant_roster||[];loadedCode=code;
   $('participantSelect').replaceChildren(new Option('Pilih nama Anda',''),...rows.map(p=>new Option(p.name,p.id)),new Option('+ Peserta baru','new'));
   $('participantSelect').disabled=false;choose();
  }catch(e){if(request!==version)return;loadedCode='';$('participantSelect').replaceChildren(new Option('Isi kode bergabung yang sesuai',''));choose();$('rosterStatus').textContent=e.message;}
 }
 function init(ctx){
  if(!$('participantSelect'))return;api=ctx.api;
  $('participantSelect').onchange=choose;
  $('joinCode').addEventListener('input',()=>{clearTimeout(timer);loadedCode='';version++;$('participantSelect').disabled=true;timer=setTimeout(load,350);});
  $('joinCode').addEventListener('blur',()=>{clearTimeout(timer);load();});load();
 }
 function registration(){
  const value=$('participantSelect').value,code=$('joinCode').value.trim().toUpperCase();
  if(!value||$('participantSelect').disabled||code!==loadedCode)throw new Error('Isi kode bergabung, lalu pilih nama peserta');
  if(value==='new')return {name:$('name').value,department:$('department').value};
  const p=rows.find(p=>p.id===value);if(!p)throw new Error('Pilih nama peserta');
  return {participant_id:p.id,name:p.name,department:p.department};
 }
 return {init,registration};
})();
