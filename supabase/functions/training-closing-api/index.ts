// Independent extra assessment. Original training API and two-day scoring are untouched.
const base=Deno.env.get('SUPABASE_URL')!,secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,anon=Deno.env.get('SUPABASE_ANON_KEY')!;
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'',allowed=['https://sae-energy.site','https://setyosae-source.github.io'];
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Access-Control-Allow-Origin':allowed.includes(origin)||/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)?origin:allowed[0],'Vary':'Origin','Access-Control-Allow-Headers':'content-type,x-panel-session','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{headers,status});
 if(req.method==='OPTIONS')return new Response(null,{headers,status:204});if(req.method!=='POST')return reply({error:'Gunakan POST'},405);
 try{
  const raw=await req.text();if(raw.length>4096)return reply({error:'Permintaan terlalu besar'},413);const v=JSON.parse(raw);
  if(typeof v.session!=='string'||v.session.length>100)return reply({error:'Sesi tidak valid'},400);
  if(!['trainer','open','close','state','start','save','submit'].includes(v.action))return reply({error:'Aksi tidak valid'},400);
  if(['trainer','open','close'].includes(v.action)){
   const token=req.headers.get('x-panel-session')||'';if(!token)return reply({error:'Silakan login trainer'},401);
   const r=await fetch(base+'/rest/v1/rpc/panel_session_user',{method:'POST',headers:{'Content-Type':'application/json',apikey:anon,Authorization:'Bearer '+anon,'x-panel-session':token},body:'{}'});const u=await r.json();
   if(!r.ok||!u?.id||!['admin','owner','direktur'].includes(u.role))return reply({error:'Sesi trainer berakhir. Login kembali.'},401);
  }
  const r=await fetch(base+'/rest/v1/rpc/training_extra_service',{method:'POST',headers:{'Content-Type':'application/json',apikey:secret,Authorization:'Bearer '+secret},body:JSON.stringify({p_action:v.action,p_session:v.session,p_payload:{token:v.token,answers:v.answers}})});const d=await r.json();return r.ok?reply(d):reply({error:d.message||'Permintaan gagal'},400);
 }catch{return reply({error:'Koneksi atau format permintaan tidak valid'},400)}
});
