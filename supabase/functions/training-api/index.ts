// Participant bearer tokens are checked in training_service; trainers use SAE's existing server sessions.
const base = Deno.env.get('SUPABASE_URL')!;
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const trainerRoles = ['owner', 'admin', 'direktur'];
async function rpc(name: string, body: unknown, panelToken = '', privileged = false) {
  const key = privileged ? service : anon;
  const r = await fetch(`${base}/rest/v1/rpc/${name}`, {
    method: 'POST', headers: {'Content-Type':'application/json', apikey:key, Authorization:`Bearer ${key}`, 'x-panel-session':panelToken}, body:JSON.stringify(body)
  });
  const data = await r.json();
  if (!r.ok) throw new Error(privileged ? (data.message || 'Permintaan gagal') : 'Autentikasi SAE gagal');
  return data;
}
Deno.serve(async (req: Request) => {
  const origin = req.headers.get('origin') || '';
  const allowed = ['https://sae-energy.site','https://setyosae-source.github.io'];
  const corsOrigin = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin) ? origin : allowed[0];
  const headers = {'Access-Control-Allow-Origin':corsOrigin,'Vary':'Origin','Access-Control-Allow-Headers':'content-type, apikey, authorization, x-panel-session','Access-Control-Allow-Methods':'POST, OPTIONS','Content-Type':'application/json','Cache-Control':'no-store'};
  const reply = (value: unknown, status=200) => new Response(JSON.stringify(value),{headers,status});
  if(req.method === 'OPTIONS') return new Response(null,{headers,status:204});
  if(req.method !== 'POST') return reply({error:'Gunakan POST'},405);
  try {
    const raw = await req.text();
    if(raw.length > 16384) return reply({error:'Permintaan terlalu besar'},413);
    const input = JSON.parse(raw);
    const session = input.session || 'skpi-i7267';
    if(typeof session !== 'string' || session.length>100) return reply({error:'Sesi tidak valid'},400);
    const action = input.action;
    if(action === 'login') {
      if(typeof input.username !== 'string' || typeof input.password !== 'string' || input.username.length>100 || input.password.length>256) return reply({error:'Isi akun SAE'},400);
      const login = await rpc('panel_secure_login',{p_username:input.username,p_password:input.password});
      if(!login?.ok || !trainerRoles.includes(login.user?.role)) return reply({error:'Akun tidak memiliki akses trainer. Gunakan akun admin, owner, atau direktur SAE.'},403);
      return reply({token:login.token,user:{name:login.user.full_name,role:login.user.role}});
    }
    if(['trainer','configure','logout','attendance_config','attendance_window','close_training','door_prepare','door_release','door_close','door_board','scoreboard_open'].includes(action)) {
      const token = req.headers.get('x-panel-session') || '';
      if(!token) return reply({error:'Silakan login trainer'},401);
      const user = await rpc('panel_session_user',{},token);
      if(!user?.id || !trainerRoles.includes(user.role)) return reply({error:'Sesi trainer berakhir atau akses ditolak'},401);
      if(action === 'logout') { await rpc('panel_secure_logout',{},token); return reply({ok:true}); }
    } else if(!['public','roster','register','state','start','save','submit','check_in','check_out','door_start','door_submit','door_state','door_move','scoreboard_claim'].includes(action)) return reply({error:'Aksi tidak valid'},400);
    // Explicit payload whitelist. The service-only RPC cannot be called directly by clients.
    const payload = Object.fromEntries(['participant_id','token','name','department','join_code','phase','duration_minutes','answers','enabled','day1_date','day2_date','require_post','day_no','mode','confirm_incomplete','slot','round_id','answer','bank_question_id','question','options','correct_index','is_final','game_key','move'].filter(k=>Object.hasOwn(input,k)).map(k=>[k,input[k]]));
    return reply(await rpc('training_final_portal',{p_action:action,p_session:session,p_payload:payload},'',true));
  } catch(e) {
    return reply({error:e instanceof SyntaxError ? 'Format permintaan tidak valid' : String(e.message || 'Permintaan gagal')},400);
  }
});

