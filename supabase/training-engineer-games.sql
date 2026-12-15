alter table public.training_game_templates add column if not exists is_active boolean not null default true;
CREATE OR REPLACE FUNCTION public.training_game_evaluate(p_config jsonb, p_solution jsonb, p_progress jsonb, p_move jsonb, p_elapsed_ms numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare kind text:=p_config->>'kind';value jsonb:=p_move->'value';progress jsonb:=coalesce(p_progress,'{}');ok boolean:=false;turns int;allowance int;seq int;total int;item jsonb;v_count int;stage_no int;expected jsonb;
begin
 if jsonb_typeof(p_move) is distinct from 'object' then raise exception 'Gerakan game tidak valid'; end if;
 if kind in('shopping','setup','monitor','care') then
  stage_no:=coalesce((progress->>'stage')::int,0);
  if p_move->>'kind' not in('solve','tool','clean','remove','install') then raise exception 'Gerakan tidak tersedia'; end if;
  if length(coalesce(p_move->>'move_id','')) not between 8 and 100 then raise exception 'Identitas gerakan tidak valid'; end if;
  if progress->>'last_move_id'=p_move->>'move_id' then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<stage_no then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<>stage_no then raise exception 'Selesaikan misi yang aktif terlebih dahulu'; end if;
  if stage_no>=jsonb_array_length(p_config->'stages') then return jsonb_build_object('progress',progress,'complete',true,'wrong',false); end if;
  expected:=p_solution->'stages'->stage_no;
  if kind='shopping' and p_move->>'kind'='solve' then
   if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih kartu belanja'; end if;
   ok:=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(value) x)=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(expected) x);
  elsif kind='setup' and p_move->>'kind'='solve' then
   if jsonb_typeof(value) is distinct from 'number' then raise exception 'Isi nilai setting dengan angka'; end if;
   ok:=abs((value#>>'{}')::numeric-(expected->>'target')::numeric)<=(expected->>'tolerance')::numeric;
  elsif kind='monitor' and p_move->>'kind'='solve' then
   if coalesce((p_move->>'step')::int,-1)<coalesce((progress->>'step')::int,0) then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
   if coalesce((p_move->>'step')::int,-1)<>coalesce((progress->>'step')::int,0) then raise exception 'Lakukan pemeriksaan sebelum menentukan tindakan'; end if;
   ok:=value=expected->case when coalesce((progress->>'step')::int,0)=0 then 'check' else 'action' end;
   if coalesce(ok,false) and coalesce((progress->>'step')::int,0)=0 then
    progress:=progress||jsonb_build_object('step',1,'last_move_id',p_move->>'move_id','feedback','✓ Data pemeriksaan tersedia');
    return jsonb_build_object('progress',progress,'complete',false,'wrong',false);
   end if;
  elsif kind='care' then
   if p_config->'stages'->stage_no->>'kind' in('dust','dustBattery') then
    if p_move->>'kind'='tool' then
     ok:=value=expected->'tool';progress:=progress||jsonb_build_object('tool',coalesce((progress->>'tool')::boolean,false) or coalesce(ok,false),'last_move_id',p_move->>'move_id','feedback',case when coalesce(ok,false) then '✓ Alat siap · usap debu' else 'Alat belum sesuai · +2 detik' end);
     return jsonb_build_object('progress',progress,'complete',false,'wrong',not coalesce(ok,false));
    end if;
    if p_move->>'kind'<>'clean' or not coalesce((progress->>'tool')::boolean,false) then raise exception 'Pilih alat yang sesuai terlebih dahulu'; end if;
    if jsonb_typeof(value) is distinct from 'array' or jsonb_array_length(value) not between 1 and 20 then raise exception 'Gerakan membersihkan tidak valid'; end if;
    if exists(select 1 from jsonb_array_elements(value) x where jsonb_typeof(x)<>'number' or (x#>>'{}')::numeric<>trunc((x#>>'{}')::numeric) or (x#>>'{}')::int not between 0 and (p_config->'stages'->stage_no->>'count')::int-1) then raise exception 'Posisi debu tidak valid'; end if;
    select coalesce(jsonb_agg(x order by x),'[]') into item from (select distinct x from jsonb_array_elements(coalesce(progress->'cleaned','[]')||value) x) cleaned;
    progress:=progress||jsonb_build_object('cleaned',item);
    ok:=jsonb_array_length(item)=(p_config->'stages'->stage_no->>'count')::int;
    if not ok then progress:=progress||jsonb_build_object('last_move_id',p_move->>'move_id','feedback','');return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
   else
    if p_move->>'kind'='remove' then
     progress:=progress||jsonb_build_object('removed',true,'last_move_id',p_move->>'move_id','feedback','Pilih pengganti sesuai kartu kebutuhan');return jsonb_build_object('progress',progress,'complete',false,'wrong',false);
    end if;
    if p_move->>'kind'<>'install' or not coalesce((progress->>'removed')::boolean,false) then raise exception 'Lepas komponen lama terlebih dahulu'; end if;
    ok:=value=expected->'part';
   end if;
  else raise exception 'Gerakan tidak sesuai jenis game'; end if;
  if coalesce(ok,false) then progress:=jsonb_build_object('stage',stage_no+1,'step',0,'last_move_id',p_move->>'move_id','feedback','✓ Misi selesai');
  else progress:=progress||jsonb_build_object('last_move_id',p_move->>'move_id','feedback','Belum tepat · +2 detik'); end if;
  return jsonb_build_object('progress',progress,'complete',coalesce(ok,false) and stage_no+1=jsonb_array_length(p_config->'stages'),'wrong',not coalesce(ok,false));
 end if;

 if kind='generator' then
  if p_move->>'kind' is distinct from 'crank' then raise exception 'Putar roda generator'; end if;
  seq:=(p_move->>'seq')::int;turns:=(p_move->>'turns')::int;
  if seq is null or seq<1 or turns is null or turns not between 1 and 3 then raise exception 'Gerakan putaran tidak valid'; end if;
  if seq<=coalesce((progress->>'seq')::int,0) then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if seq<>coalesce((progress->>'seq')::int,0)+1 then raise exception 'Sinkronkan putaran sebelum melanjutkan'; end if;
  total:=coalesce((progress->>'turns')::int,0);
  allowance:=greatest(0,floor(p_elapsed_ms/(p_config->>'minimum_turn_ms')::int)::int-total);
  total:=least((p_config->>'target_turns')::int,total+least(turns,allowance));
  progress:=jsonb_build_object('seq',seq,'turns',total,'houses',floor(total/(p_config->>'turns_per_house')::numeric));
  ok:=total>=(p_config->>'target_turns')::int;
  return jsonb_build_object('progress',progress,'complete',ok,'wrong',false);
 end if;
 if p_move->>'kind' is distinct from 'solve' then raise exception 'Periksa susunan game terlebih dahulu'; end if;
 if length(coalesce(p_move->>'move_id','')) not between 8 and 100 then raise exception 'Identitas gerakan tidak valid'; end if;
 if progress->>'last_move_id'=p_move->>'move_id' then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
 if kind='safety' then
  stage_no:=coalesce((progress->>'stage')::int,0);
  if stage_no>=jsonb_array_length(p_config->'stages') then return jsonb_build_object('progress',progress,'complete',true,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<stage_no then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<>stage_no then raise exception 'Selesaikan tahap Safety yang aktif terlebih dahulu'; end if;
  expected:=p_solution->'stages'->stage_no;
  if p_config->'stages'->stage_no->>'type' in('find','select') then
   if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih item pada ilustrasi'; end if;
   ok:=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(value) x)=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(expected) x);
  else ok:=value=expected; end if;
  progress:=jsonb_build_object('stage',stage_no+case when coalesce(ok,false) then 1 else 0 end,'last_move_id',p_move->>'move_id','checks',coalesce((progress->>'checks')::int,0)+1,'feedback',case when coalesce(ok,false) then '✓ Tahap selesai' else 'Belum tepat · +2 detik' end);
  return jsonb_build_object('progress',progress,'complete',coalesce(ok,false) and stage_no+1=jsonb_array_length(p_config->'stages'),'wrong',not coalesce(ok,false));
 end if;

 if kind='circuit' then
  if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih switch pada diagram'; end if;
  if p_config->>'version'='2' then
   stage_no:=coalesce((progress->>'stage')::int,0);
   if stage_no>=jsonb_array_length(p_config->'stages') then return jsonb_build_object('progress',progress,'complete',true,'wrong',false); end if;
   -- Stage claims are never trusted; stale requests return current progress without advancing.
   if coalesce((p_move->>'stage')::int,-1)<stage_no then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
   expected:=p_solution->'stages'->stage_no->'switches';
   ok:=p_move->>'stage'=stage_no::text and
     (select jsonb_agg(x order by x) from jsonb_array_elements(value) x) is not distinct from
     (select jsonb_agg(x order by x) from jsonb_array_elements(expected) x);
   progress:=progress||jsonb_build_object('last_move_id',p_move->>'move_id','stage',stage_no+case when coalesce(ok,false) then 1 else 0 end,
     'value',value,'locked_switches',case when coalesce(ok,false) then value else coalesce(progress->'locked_switches','[]'::jsonb) end,
     'checks',coalesce((progress->>'checks')::int,0)+1,
     'feedback',case when coalesce(ok,false) then (p_config->'stages'->stage_no->>'label')||' terhubung. '||case when stage_no=3 then 'Empat target selesai. UPS beroperasi normal.' else 'Lanjutkan target berikutnya.' end else 'Jalur atau urutan target belum tepat. Periksa kembali; penalti 2 detik.' end);
   return jsonb_build_object('progress',progress,'complete',coalesce(ok,false) and stage_no+1=jsonb_array_length(p_config->'stages'),'wrong',not coalesce(ok,false));
  end if;
  ok:=(select jsonb_agg(x order by x) from jsonb_array_elements(value) x) is not distinct from (select jsonb_agg(x order by x) from jsonb_array_elements(p_solution->'switches') x);
 elsif kind='components' then ok:=value=p_solution;
 elsif kind='power_path' then ok:=value=p_solution->'path';
 elsif kind='alarm' then ok:=value=p_solution;
 elsif kind='load_priority' then
  if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih beban'; end if;
  total:=0;v_count:=0;ok:=true;
  for item in select * from jsonb_array_elements(p_config->'loads') loop
   if value ? (item->>'id') then total:=total+(item->>'watts')::int;v_count:=v_count+1;
   elsif (item->>'critical')::boolean then ok:=false; end if;
  end loop;
  ok:=ok and total<=(p_config->>'capacity_w')::int and v_count=jsonb_array_length(value);
 else raise exception 'Jenis game tidak tersedia'; end if;
 progress:=jsonb_build_object('last_move_id',p_move->>'move_id','value',value,'checks',coalesce((progress->>'checks')::int,0)+1,'feedback',case when coalesce(ok,false) then 'Tantangan selesai' else 'Susunan belum tepat. Periksa kembali; penalti 2 detik.' end);
 return jsonb_build_object('progress',progress,'complete',coalesce(ok,false),'wrong',not coalesce(ok,false));
end $function$

;
CREATE OR REPLACE FUNCTION public.training_portal(p_action text, p_session text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s public.training_sessions%rowtype; p public.training_participants%rowtype; d public.training_days%rowtype;
 result jsonb; day_rows jsonb; participant_rows jsonb; summary jsonb; item jsonb; v_day int; v_date1 date; v_date2 date;
 v_enabled boolean; v_mode text; v_hash text; v_missing int; v_action text:=p_action;
begin
 select * into s from public.training_sessions where id=p_session for update;
 if not found then raise exception 'Sesi training tidak ditemukan'; end if;
 -- Core expiry/grading remains the single source of assessment results.
 if p_action='door_state' then return public.training_doorprize_service('door_state',p_session,p_payload); end if;
 perform public.training_service('public',p_session,'{}');
 if p_action='attendance_config' then
   v_enabled:=coalesce((p_payload->>'enabled')::boolean,false);
   v_date1:=nullif(p_payload->>'day1_date','')::date;
   v_date2:=nullif(p_payload->>'day2_date','')::date;
   if v_enabled and (v_date1 is null or v_date2 is null or v_date2<=v_date1) then raise exception 'Isi tanggal hari pertama dan kedua; tanggal hari kedua harus sesudah hari pertama'; end if;
   if not v_enabled and exists(select 1 from public.training_attendance where session_id=s.id) then raise exception 'Absensi sudah tercatat dan tidak dapat dinonaktifkan'; end if;
   if exists(select 1 from public.training_days x where x.session_id=s.id and x.scheduled_date is distinct from case when x.day_no=1 then v_date1 else v_date2 end and exists(select 1 from public.training_attendance a where a.session_id=x.session_id and a.day_no=x.day_no)) then raise exception 'Tanggal hari yang sudah memiliki absensi tidak dapat diubah'; end if;
   insert into public.training_days(session_id,day_no,scheduled_date) values(s.id,1,v_date1),(s.id,2,v_date2)
   on conflict(session_id,day_no) do update set scheduled_date=excluded.scheduled_date;
   update public.training_sessions set attendance_enabled=v_enabled,require_post_for_checkout=coalesce((p_payload->>'require_post')::boolean,true) where id=s.id returning * into s;
   v_action:='trainer';
 elsif p_action='attendance_window' then
   if not s.attendance_enabled then raise exception 'Aktifkan absensi dan atur tanggal terlebih dahulu'; end if;
   if s.attendance_closed_at is not null then raise exception 'Kegiatan sudah ditutup. Buka kembali tahap training terlebih dahulu'; end if;
   v_day:=(p_payload->>'day_no')::int;v_mode:=p_payload->>'mode';
   if v_day not in(1,2) or v_mode not in('in','out','closed') then raise exception 'Hari atau jenis absensi tidak valid'; end if;
   select * into d from public.training_days where session_id=s.id and day_no=v_day;
   if not found or d.scheduled_date is null then raise exception 'Tanggal training belum ditentukan'; end if;
   if v_day=2 and not exists(select 1 from public.training_days where session_id=s.id and day_no=1 and closed_at is not null) then raise exception 'Tutup absensi hari pertama sebelum membuka hari kedua'; end if;
   if v_day=1 and v_mode<>'closed' and exists(select 1 from public.training_attendance where session_id=s.id and day_no=2) then raise exception 'Hari kedua sudah berjalan; absensi hari pertama tidak dapat dibuka ulang'; end if;
   if v_mode='closed' then
     if exists(select 1 from public.training_attempts a join public.training_participants x on x.id=a.participant_id where x.session_id=s.id and a.submitted_at is null) then raise exception 'Masih ada peserta mengerjakan test. Tunggu selesai atau tutup tahap test dahulu'; end if;
     select count(*) into v_missing from public.training_attendance where session_id=s.id and day_no=v_day and checked_out_at is null;
     if v_missing>0 and not coalesce((p_payload->>'confirm_incomplete')::boolean,false) then raise exception '% peserta belum absen keluar. Konfirmasi penutupan dengan data belum lengkap',v_missing; end if;
   end if;
   if v_day=2 and v_mode='closed' then for item in select jsonb_build_object('round_id',id) from public.training_doorprize_rounds where session_id=s.id and state='released' loop perform public.training_doorprize_service('door_close',s.id,item); end loop; end if;
   update public.training_days set checkin_open=v_mode='in',checkout_open=v_mode='out',closed_at=case when v_mode='closed' then coalesce(closed_at,now()) end where session_id=s.id and day_no=v_day;
   if v_day=2 then update public.training_sessions set doorprize_stage=case when v_mode='in' then 'opening' when v_mode='out' then 'closing' else 'closed' end where id=s.id returning * into s; end if;
   v_action:='trainer';
 elsif p_action='close_training' then
   if not s.attendance_enabled then raise exception 'Absensi belum diaktifkan'; end if;
   if exists(select 1 from public.training_attempts a join public.training_participants x on x.id=a.participant_id where x.session_id=s.id and a.submitted_at is null) then raise exception 'Masih ada peserta mengerjakan test. Tunggu selesai atau tutup tahap test dahulu'; end if;
   if not exists(select 1 from public.training_days where session_id=s.id and day_no=1 and closed_at is not null) then raise exception 'Tutup absensi hari pertama terlebih dahulu'; end if;
   select count(*) into v_missing from public.training_participants x where x.session_id=s.id and not (public.training_attendance_summary(x.id)->>'complete')::boolean;
   if v_missing>0 and not coalesce((p_payload->>'confirm_incomplete')::boolean,false) then raise exception '% peserta memiliki data belum lengkap. Konfirmasi penutupan tanpa mengubah data absensi',v_missing; end if;
   for item in select jsonb_build_object('round_id',id) from public.training_doorprize_rounds where session_id=s.id and state='released' loop perform public.training_doorprize_service('door_close',s.id,item); end loop;
   perform public.training_service('configure',s.id,jsonb_build_object('phase','finished','duration_minutes',s.duration_minutes));
   update public.training_days set checkin_open=false,checkout_open=false,closed_at=coalesce(closed_at,now()) where session_id=s.id;
   update public.training_sessions set doorprize_stage='closed',attendance_closed_at=coalesce(attendance_closed_at,now()) where id=s.id returning * into s;
   v_action:='trainer';
 end if;

 if p_action in('check_in','check_out') or (p_action='start' and s.attendance_enabled) then
   if not s.attendance_enabled then raise exception 'Absensi belum diaktifkan'; end if;
   if length(coalesce(p_payload->>'token',''))<32 or length(p_payload->>'token')>160 then raise exception 'Identitas peserta tidak valid'; end if;
   v_hash:=encode(extensions.digest(p_payload->>'token','sha256'),'hex');
   select * into p from public.training_participants where id=public.training_participant_identity(s.id,v_hash);
   if not found then raise exception 'Identitas peserta tidak ditemukan. Daftar melalui QR trainer'; end if;
   if s.attendance_closed_at is not null then raise exception 'Kegiatan training sudah ditutup oleh trainer'; end if;
   if p_action='start' then
     v_day:=1;
     if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=v_day and checked_out_at is null and exists(select 1 from public.training_days where session_id=s.id and day_no=1 and closed_at is null)) then raise exception 'Absen masuk hari % terlebih dahulu',v_day; end if;
   else
     v_day:=(p_payload->>'day_no')::int;
     if v_day not in(1,2) then raise exception 'Hari absensi tidak valid'; end if;
     select * into d from public.training_days where session_id=s.id and day_no=v_day;
     if not found then raise exception 'Jadwal absensi belum tersedia'; end if;
     if p_action='check_in' then
       if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=v_day) then
         if d.closed_at is not null or (d.scheduled_date is distinct from (clock_timestamp() at time zone 'Asia/Jakarta')::date) or not (d.checkin_open or (v_day=2 and d.scheduled_date=(clock_timestamp() at time zone 'Asia/Jakarta')::date) or (v_day=1 and s.phase='post' and d.checkout_open)) then raise exception 'Absen masuk hari % belum dibuka oleh trainer',v_day; end if;
         insert into public.training_attendance(participant_id,session_id,day_no) values(p.id,s.id,v_day);
       end if;
       if v_day=1 and s.phase='pre' and exists(select 1 from public.training_attendance where participant_id=p.id and day_no=1 and checked_out_at is null) then perform public.training_service('start',s.id,p_payload); end if;
     else
       if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=v_day) then raise exception 'Absen masuk hari % belum tercatat',v_day; end if;
       if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=v_day and checked_out_at is not null) then
         if not d.checkout_open or d.closed_at is not null then raise exception 'Absen keluar hari % belum dibuka oleh trainer',v_day; end if;
         if exists(select 1 from public.training_attempts where participant_id=p.id and submitted_at is null) then raise exception 'Selesaikan test yang sedang dikerjakan terlebih dahulu'; end if;
         if v_day=1 and s.require_post_for_checkout and not exists(select 1 from public.training_attempts where participant_id=p.id and phase='post' and submitted_at is not null) then raise exception 'Selesaikan post-test sebelum absen keluar hari pertama'; end if;
         update public.training_attendance set checked_out_at=now() where participant_id=p.id and day_no=v_day;
       end if;
     end if;
     v_action:='state';
   end if;
 end if;
 if p_action='door_board' then return public.training_doorprize_service('door_board',s.id,p_payload); end if;
 if p_action in('door_prepare','door_release','door_close') then perform public.training_doorprize_service(p_action,s.id,p_payload);v_action:='trainer'; end if;
 if p_action in('door_start','door_submit','door_move') then perform public.training_doorprize_service(p_action,s.id,p_payload);v_action:='state'; end if;
 if p_action='configure' and p_payload->>'phase'='post' and s.attendance_enabled then update public.training_days set checkin_open=false,checkout_open=true where session_id=s.id and day_no=1 and closed_at is null; end if;
 -- Reopen attendance only through the already-authenticated trainer phase control.
 if p_action='configure' and p_payload->>'phase'<>'finished' and s.attendance_closed_at is not null then
   update public.training_sessions set attendance_closed_at=null where id=s.id returning * into s;
 end if;
 result:=public.training_service(v_action,p_session,p_payload);
 if p_action='submit' and p_payload->>'phase'='post' and s.attendance_enabled then
   if exists(select 1 from public.training_days where session_id=s.id and day_no=1 and checkout_open and closed_at is null) then
     update public.training_attendance set checked_out_at=coalesce(checked_out_at,now()) where participant_id=(result->'participant'->>'id')::uuid and day_no=1;
   end if;
 end if;
 select * into s from public.training_sessions where id=p_session;
 select coalesce(jsonb_agg(jsonb_build_object('day_no',g.day_no,'scheduled_date',x.scheduled_date,'checkin_open',coalesce(x.checkin_open,false),'self_checkin',coalesce(x.day_no=2 and x.scheduled_date=(clock_timestamp() at time zone 'Asia/Jakarta')::date and x.closed_at is null and s.attendance_closed_at is null and s.scoreboard_opened_at is null,false),'checkout_open',coalesce(x.checkout_open,false),'closed_at',x.closed_at) order by g.day_no),'[]') into day_rows
 from generate_series(1,2) g(day_no) left join public.training_days x on x.session_id=s.id and x.day_no=g.day_no;
 result:=jsonb_set(result,'{session}',(result->'session')||jsonb_build_object('attendance_enabled',s.attendance_enabled,'require_post_for_checkout',s.require_post_for_checkout,'attendance_closed_at',s.attendance_closed_at,'doorprize_stage',s.doorprize_stage,'days',day_rows));
 if result ? 'participant' then
   summary:=public.training_attendance_summary((result->'participant'->>'id')::uuid);
   result:=result||jsonb_build_object('attendance',summary)||public.training_doorprize_service('door_state',s.id,p_payload);
 end if;
 if result ? 'participants' then
   select coalesce(jsonb_agg(x.value||jsonb_build_object('attendance',public.training_attendance_summary((x.value->>'id')::uuid)) order by x.ord),'[]') into participant_rows
   from jsonb_array_elements(result->'participants') with ordinality x(value,ord);
   result:=jsonb_set(result,'{participants}',participant_rows);
   result:=result||jsonb_build_object('doorprize_rounds',(select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('winner_name',(select name from public.training_participants where id=r.winner_participant_id)) order by sequence),'[]') from public.training_doorprize_rounds r where session_id=s.id),'doorprize_games',(select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'title',title,'slot',slot) order by case game_key when 'shopping' then 1 when 'setup' then 2 when 'monitor' then 3 when 'care' then 4 when 'safety' then 5 else 99 end),'[]') from public.training_game_templates where is_active),'doorprize_bank',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'question',question,'options',options,'correct_index',correct_index) order by id),'[]') from public.training_questions where session_id=s.id));
 end if;
 return result;
end $function$

;
insert into public.training_game_templates(game_key,title,slot,question,config,solution,is_active) values ('shopping','Belanja Engineer','opening','Selesaikan seluruh misi Belanja Engineer.','{"kind": "shopping", "version": 1, "stages": [{"q": "Pilih varian input yang tersedia dalam katalog UPS industri.", "cards": [["1ph", "1 fase", "1~"], ["3ph", "3 fase", "3~"], ["dc", "DC langsung sebagai input AC", "⎓"]], "brief": ""}, {"q": "Pilih varian output UPS industri yang tersedia untuk kebutuhan customer.", "cards": [["1ph", "Output 1 fase", "1~"], ["3ph", "Output 3 fase", "3~"], ["any", "Satu unit pasti cocok untuk semua fase", "?"]], "brief": ""}, {"q": "Jenis baterai apa yang dapat menjadi pilihan UPS industri yang kompatibel?", "cards": [["vrla", "VRLA", "🔋"], ["nicd", "NiCd", "🔋"], ["lithium", "Lithium-ion", "🔋"], ["mix", "Campur semua jenis dalam satu string", "⛔"]], "brief": ""}, {"q": "UPS input rectifier 3 fase, output 1 fase 230 VAC. Pilih suplai terminal bypass.", "cards": [["1ph", "1 fase 230 VAC", "1~"], ["3ph", "3 fase 400 VAC langsung ke bypass 1 fase", "3~"], ["dc", "220 VDC", "⎓"]], "brief": "Bypass langsung · tanpa trafo penyesuai"}, {"q": "Target tepat 220 V nominal: VRLA 2 V/sel, 6 sel/blok. Pilih hasil perhitungan yang benar.", "cards": [["exact", "110 sel; 18⅓ blok → perlu klarifikasi desain", "📐"], ["18", "18 blok pasti tepat 220 V", "18"], ["19", "19 blok pasti tepat 220 V", "19"]], "brief": ""}]}'::jsonb,'{"stages": [["1ph", "3ph"], ["1ph", "3ph"], ["vrla", "nicd", "lithium"], ["1ph"], ["exact"]]}'::jsonb,true) on conflict(game_key) do update set title=excluded.title,question=excluded.question,config=excluded.config,solution=excluded.solution,is_active=true;
insert into public.training_game_templates(game_key,title,slot,question,config,solution,is_active) values ('setup','Setting Unit','opening','Selesaikan seluruh misi Setting Unit.','{"kind": "setup", "version": 1, "stages": [{"label": "Floating bank VRLA", "q": "Atur floating bank berdasarkan 108 sel yang benar-benar digunakan.", "brief": "18 blok × 6 sel • Floating 2,30 V/sel", "unit": "VDC", "min": 220, "max": 270, "step": 0.1, "initial": 230}, {"label": "Battery charge current limit", "q": "Atur batas arus pengisian untuk tiga string yang tersedia.", "brief": "3 string × 250 Ah • Batas charge 10%", "unit": "A", "min": 0, "max": 150, "step": 1, "initial": 25}, {"label": "Rectifier current limit", "q": "Atur batas arus total rectifier sesuai setting sheet.", "brief": "Rating 250 A • Batas total disetujui = rating", "unit": "A", "min": 50, "max": 350, "step": 1, "initial": 150}, {"label": "Inverter output voltage", "q": "Pilih parameter inverter output voltage, lalu atur tegangannya.", "brief": "Beban: 1 fase • 230 VAC", "unit": "VAC", "min": 200, "max": 250, "step": 1, "initial": 220}]}'::jsonb,'{"stages": [{"target": 248.4, "tolerance": 0.01}, {"target": 75, "tolerance": 0.01}, {"target": 250, "tolerance": 0.01}, {"target": 230, "tolerance": 0.01}]}'::jsonb,true) on conflict(game_key) do update set title=excluded.title,question=excluded.question,config=excluded.config,solution=excluded.solution,is_active=true;
insert into public.training_game_templates(game_key,title,slot,question,config,solution,is_active) values ('monitor','Monitoring & Alarm','opening','Selesaikan seluruh misi Monitoring & Alarm.','{"kind": "monitor", "version": 1, "stages": [{"alarm": "MAINS NOT OK", "context": "Operator melaporkan sumber AC masih tersedia.", "checks": ["Periksa tegangan/frekuensi input, status breaker dan alarm terkait", "Reset alarm agar sumber dianggap normal", "Langsung simpulkan PLN padam"], "actions": ["Telusuri penyebab penyimpangan input sesuai SOP; pantau suplai beban dan koordinasikan pemulihan", "Lebarkan batas proteksi agar alarm hilang"], "inspection": "Sumber tersedia; parameter input di luar rentang yang disetujui."}, {"alarm": "BATTERY BREAKER OPEN", "context": "Rectifier berjalan dan beban masih menyala.", "checks": ["Periksa status jalur baterai dan kesiapan backup", "Pastikan layar menyala saja"], "actions": ["Nyatakan backup tersedia karena beban masih menyala", "Laporkan jalur baterai belum siap; periksa penyebab dan prosedur pemulihan sebelum switching"], "inspection": "Beban tersuplai rectifier. Breaker baterai terbuka; backup belum siap."}, {"alarm": "RECTIFIER FANS FAILURE", "context": "Log menunjukkan suhu kabinet meningkat.", "checks": ["Periksa kondisi fan, suplai fan dan hambatan ventilasi", "Hapus log suhu"], "actions": ["Koordinasikan penanganan pendinginan/fan sesuai SOP, serta evaluasi beban dan kondisi operasi", "Tunggu sampai unit trip tanpa menindaklanjuti"], "inspection": "Satu fan tidak bekerja. Kisi kotor; tren suhu meningkat."}, {"alarm": "RECTIFIER OUTPUT HIGH VOLTAGE", "context": "Nilai pada HMI melampaui target operasi yang disetujui.", "checks": ["Periksa mode/setting aktif dan verifikasi tegangan dengan metode ukur yang disetujui", "Langsung turunkan floating tanpa verifikasi"], "actions": ["Ubah angka indikasi HMI saja sampai terlihat normal", "Telusuri setting, mode dan penyebab output; koordinasikan koreksi sesuai prosedur"], "inspection": "Alat acuan mengonfirmasi tegangan aktual di luar target mode operasi."}, {"alarm": "PT100 PROBE DISCONNECTED", "context": "Pembacaan suhu tidak tersedia atau tidak dapat dipercaya.", "checks": ["Periksa kondisi sensor dan koneksinya melalui prosedur teknisi", "Anggap suhu selalu 25°C"], "actions": ["Pulihkan fungsi sensor sesuai prosedur dan verifikasi pembacaan serta fungsi terkait", "Naikkan floating untuk mengganti sensor yang putus"], "inspection": "Koneksi PT100 bermasalah. Pembacaan suhu dan fungsi terkait perlu diverifikasi."}, {"alarm": "POSITIVE EARTH FAILURE", "context": "Alarm gangguan isolasi sisi positif sistem DC muncul.", "checks": ["Periksa indikasi earth fault dan telusuri feeder sesuai prosedur tanpa mengganggu beban kritis", "Hubungkan positif DC langsung ke earth agar alarm hilang", "Lakukan megger pada rangkaian elektronik yang masih berenergi"], "actions": ["Koordinasikan pelokalan dan perbaikan gangguan isolasi sesuai SOP; verifikasi pemulihan setelah penanganan", "Putus semua feeder tanpa koordinasi"], "inspection": "Gangguan isolasi terindikasi pada satu jalur. Pelokalan feeder perlu koordinasi."}, {"alarm": "INVERTER FAULT", "context": "Dalam skenario ini, beban sudah tersuplai bypass yang tersedia dan memenuhi syarat.", "checks": ["Verifikasi sumber yang memasok beban, status inverter dan kronologi event/alarm", "Anggap inverter sehat karena beban masih menyala"], "actions": ["Paksa transfer kembali ke inverter yang masih fault", "Pertahankan kondisi suplai yang aman, laporkan dan telusuri penyebab sebelum pemulihan sesuai SOP"], "inspection": "Beban tersuplai bypass yang memenuhi syarat. Inverter masih fault."}]}'::jsonb,'{"stages": [{"check": 0, "action": 0}, {"check": 0, "action": 1}, {"check": 0, "action": 0}, {"check": 0, "action": 1}, {"check": 0, "action": 0}, {"check": 0, "action": 0}, {"check": 0, "action": 1}]}'::jsonb,true) on conflict(game_key) do update set title=excluded.title,question=excluded.question,config=excluded.config,solution=excluded.solution,is_active=true;
insert into public.training_game_templates(game_key,title,slot,question,config,solution,is_active) values ('care','Perawatan Unit','opening','Selesaikan seluruh misi Perawatan Unit.','{"kind": "care", "version": 1, "stages": [{"kind": "dust", "title": "Bersihkan debu pada fan", "caption": "Fan maket tertutup debu. Sapu seluruh debunya.", "count": 14, "tools": [["brush", "🖌", "Kuas lembut kering"], ["spray", "💦", "Semprotan air"], ["wire", "▥", "Sikat kawat"]]}, {"kind": "lamp", "title": "Ganti lampu yang mati", "caption": "Kartu kebutuhan latihan: lampu 230 VAC · 5 W · E14.", "parts": [["p0", "12 VDC · 5 W · E14"], ["p1", "230 VAC · 5 W · E14"], ["p2", "230 VAC · 5 W · E27"]]}, {"kind": "dustBattery", "title": "Bersihkan casing baterai", "caption": "Baterai contoh dengan terminal terlindungi. Bersihkan debu pada casing.", "count": 10, "tools": [["solvent", "🧴", "Solvent"], ["cloth", "🧽", "Kain lembut kering"], ["wire", "▥", "Sikat kawat"]]}, {"kind": "fan", "title": "Ganti fan yang rusak", "caption": "Kartu kebutuhan latihan: fan 24 VDC · 80 mm, karakteristik lain dianggap sesuai kartu.", "parts": [["p0", "230 VAC · 80 mm"], ["p1", "24 VDC · 120 mm"], ["p2", "24 VDC · 80 mm"]]}, {"kind": "fuse", "title": "Ganti fuse sesuai spesifikasi", "caption": "Kartu latihan: 6 A · 250 VDC · 10×38; kurva dan kemampuan pemutusan harus sesuai drawing.", "parts": [["p0", "6 A · AC saja · 10×38"], ["p1", "6 A · 250 VDC · 10×38 · sesuai drawing"], ["p2", "10 A · 250 VDC · 10×38"]]}]}'::jsonb,'{"stages": [{"tool": "brush"}, {"part": "p1"}, {"tool": "cloth"}, {"part": "p2"}, {"part": "p1"}]}'::jsonb,true) on conflict(game_key) do update set title=excluded.title,question=excluded.question,config=excluded.config,solution=excluded.solution,is_active=true;
update public.training_game_templates set is_active=game_key in('shopping','setup','monitor','care','safety');
