create table if not exists public.training_participant_devices (
 session_id text not null references public.training_sessions(id) on delete cascade,
 token_hash text not null check(length(token_hash)=64),
 participant_id uuid not null references public.training_participants(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(session_id,token_hash)
);
create index if not exists training_participant_devices_participant_idx on public.training_participant_devices(participant_id);
alter table public.training_participant_devices enable row level security;
revoke all on public.training_participant_devices from public,anon,authenticated;
grant select,insert,update,delete on public.training_participant_devices to service_role;

create or replace function public.training_participant_identity(p_session text,p_hash text) returns uuid
language sql stable set search_path='' as $$
 select id from public.training_participants where session_id=p_session and token_hash=p_hash
 union all
 select d.participant_id from public.training_participant_devices d join public.training_participants p on p.id=d.participant_id and p.session_id=d.session_id where d.session_id=p_session and d.token_hash=p_hash
 limit 1
$$;
revoke all on function public.training_participant_identity(text,text) from public,anon,authenticated;
grant execute on function public.training_participant_identity(text,text) to service_role;

CREATE OR REPLACE FUNCTION public.training_service(p_action text, p_session text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 s public.training_sessions%rowtype; p public.training_participants%rowtype; a public.training_attempts%rowtype;
 result jsonb; qs jsonb; rows jsonb; v_hash text; v_phase text; v_answers jsonb; v_count int; v_score numeric;
begin
 select * into s from public.training_sessions where id=p_session for update;
 if not found then raise exception 'Sesi training tidak ditemukan'; end if;
 -- Finalize expired attempts using only answers saved before the deadline.
 update public.training_attempts t set submitted_at=now(),score=(
   select round(100.0*count(*) filter(where public.training_option_index((select token_hash from public.training_participants where id=t.participant_id),q.id,(t.answers->>q.id::text)::int)=q.correct_index)/nullif(count(*),0),2)
   from public.training_questions q where q.session_id=s.id)
 where t.submitted_at is null and t.deadline<=now() and t.participant_id in
   (select id from public.training_participants where session_id=s.id);
 if p_action='configure' then
   v_phase:=p_payload->>'phase';
   if v_phase not in ('closed','pre','post','finished') then raise exception 'Tahap tidak valid'; end if;
   if s.phase='post' and v_phase='pre' then raise exception 'Selesaikan sesi terlebih dahulu sebelum membuka kembali pre-test'; end if;
   if (p_payload->>'duration_minutes')::int not between 1 and 120 then raise exception 'Durasi harus 1-120 menit'; end if;
   -- End the previous test before changing phase; saved responses remain reportable.
   if s.phase<>v_phase then
     update public.training_attempts t set submitted_at=now(),score=(
       select round(100.0*count(*) filter(where public.training_option_index((select token_hash from public.training_participants where id=t.participant_id),q.id,(t.answers->>q.id::text)::int)=q.correct_index)/nullif(count(*),0),2)
       from public.training_questions q where q.session_id=s.id)
     where t.submitted_at is null and t.participant_id in(select id from public.training_participants where session_id=s.id);
   end if;
   update public.training_sessions set phase=v_phase,duration_minutes=(p_payload->>'duration_minutes')::int where id=s.id returning * into s;
 end if;
 result:=jsonb_build_object('session',jsonb_build_object('id',s.id,'title',s.title,'customer',s.customer,'project_no',s.project_no,'phase',s.phase,'duration_minutes',s.duration_minutes),'server_time',now(),'question_count',(select count(*) from public.training_questions where session_id=s.id));
 if p_action in ('trainer','configure') then
   select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'department',x.department,'created_at',x.created_at,'attempts',
     (select coalesce(jsonb_agg(to_jsonb(t)-'participant_id'),'[]') from public.training_attempts t where t.participant_id=x.id)) order by x.created_at),'[]') into rows
   from public.training_participants x where x.session_id=s.id;
   return result||jsonb_build_object('participants',rows,'join_code',s.join_code,'question_count',(select count(*) from public.training_questions where session_id=s.id));
 end if;
 if p_action='roster' then
   if coalesce(p_payload->>'join_code','')='' or p_payload->>'join_code' is distinct from s.join_code then raise exception 'Kode bergabung tidak sesuai'; end if;
   return result||jsonb_build_object('participant_roster',(select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'department',x.department) order by lower(x.name),x.id),'[]') from public.training_participants x where x.session_id=s.id));
 end if;
 if p_action='public' then
   return result||jsonb_build_object('question_count',(select count(*) from public.training_questions where session_id=s.id));
 end if;
 if length(coalesce(p_payload->>'token',''))<32 or length(p_payload->>'token')>160 then raise exception 'Identitas peserta tidak valid'; end if;
 v_hash:=encode(extensions.digest(p_payload->>'token','sha256'),'hex');
 select * into p from public.training_participants where id=public.training_participant_identity(s.id,v_hash);
 if p_action='register' and nullif(p_payload->>'participant_id','') is not null and p.id is not null and p.id<>(p_payload->>'participant_id')::uuid then raise exception 'Perangkat sudah tersambung ke peserta lain'; end if;
 if p_action='register' and p.id is null then
   if s.attendance_closed_at is not null or (s.phase='finished' and not s.attendance_enabled) then raise exception 'Pendaftaran peserta sudah ditutup'; end if;
   if p_payload->>'join_code' is distinct from s.join_code then raise exception 'Kode bergabung tidak sesuai'; end if;
   if nullif(p_payload->>'participant_id','') is not null then
     select * into p from public.training_participants where id=(p_payload->>'participant_id')::uuid and session_id=s.id;
     if not found then raise exception 'Nama peserta tidak ditemukan dalam sesi ini'; end if;
     insert into public.training_participant_devices(session_id,token_hash,participant_id) values(s.id,v_hash,p.id);
   else
     if length(trim(coalesce(p_payload->>'name',''))) not between 2 and 100 or length(trim(coalesce(p_payload->>'department',''))) not between 1 and 100 then raise exception 'Isi nama dan bagian dengan benar'; end if;
     if exists(select 1 from public.training_participants x where x.session_id=s.id and lower(regexp_replace(trim(x.name),'[[:space:]]+',' ','g'))=lower(regexp_replace(trim(p_payload->>'name'),'[[:space:]]+',' ','g'))) then raise exception 'Nama sudah terdaftar. Pilih nama dari daftar peserta'; end if;
     insert into public.training_participants(session_id,name,department,token_hash) values(s.id,regexp_replace(trim(p_payload->>'name'),'[[:space:]]+',' ','g'),trim(p_payload->>'department'),v_hash) returning * into p;
   end if;
 end if;
 if p.id is null then raise exception 'Identitas peserta tidak ditemukan. Daftar melalui QR trainer'; end if;
 -- Preserve the original option order and historic grading across devices.
 v_hash:=p.token_hash;
 if p_action='start' then
   if s.phase not in ('pre','post') then raise exception 'Test belum dibuka oleh trainer'; end if;
   -- Late participants may take post-test without a fabricated pre-test result.
   insert into public.training_attempts(participant_id,phase,deadline,answers) values(p.id,s.phase,now()+make_interval(mins=>s.duration_minutes),'{}') on conflict do nothing;
 end if;
 if p_action in ('save','submit') then
   v_phase:=p_payload->>'phase';
   select * into a from public.training_attempts where participant_id=p.id and phase=v_phase for update;
   if not found then raise exception 'Test belum dimulai'; end if;
   if a.submitted_at is null then
     if s.phase<>v_phase then raise exception 'Tahap test sudah berubah'; end if;
     v_answers:=p_payload->'answers';
     if jsonb_typeof(v_answers) is distinct from 'object' then raise exception 'Format jawaban tidak valid'; end if;
     if exists(select 1 from jsonb_each(v_answers) v where not exists(select 1 from public.training_questions q where q.session_id=s.id and q.id::text=v.key) or v.value::text not in ('0','1','2','3')) then raise exception 'Pilihan jawaban tidak valid'; end if;
     select count(*),round(100.0*count(*) filter(where public.training_option_index(v_hash,q.id,(v_answers->>q.id::text)::int)=q.correct_index)/nullif(count(*),0),2) into v_count,v_score from public.training_questions q where q.session_id=s.id;
     if v_count=0 then raise exception 'Bank soal belum tersedia'; end if;
     update public.training_attempts set answers=v_answers,submitted_at=case when p_action='submit' then now() end,score=case when p_action='submit' then v_score end where participant_id=p.id and phase=v_phase;
   end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(t)-'participant_id' order by phase),'[]') into rows from public.training_attempts t where participant_id=p.id;
 select coalesce(jsonb_agg((to_jsonb(q)-'correct_index')||jsonb_build_object('options',(select jsonb_agg(q.options->public.training_option_index(v_hash,q.id,i) order by i) from generate_series(0,3) i)) order by id),'[]') into qs from public.training_questions q where q.session_id=s.id and exists(select 1 from public.training_attempts t where t.participant_id=p.id and t.phase=s.phase and t.submitted_at is null);
 return result||jsonb_build_object('participant',jsonb_build_object('id',p.id,'name',p.name,'department',p.department),'attempts',rows,'questions',qs);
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
   result:=result||jsonb_build_object('doorprize_rounds',(select coalesce(jsonb_agg(to_jsonb(r)||jsonb_build_object('winner_name',(select name from public.training_participants where id=r.winner_participant_id)) order by sequence),'[]') from public.training_doorprize_rounds r where session_id=s.id),'doorprize_games',(select coalesce(jsonb_agg(jsonb_build_object('game_key',game_key,'title',title,'slot',slot) order by case game_key when 'generator' then 1 when 'circuit' then 2 when 'components' then 3 when 'power_path' then 4 when 'alarm' then 5 else 6 end),'[]') from public.training_game_templates),'doorprize_bank',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'question',question,'options',options,'correct_index',correct_index) order by id),'[]') from public.training_questions where session_id=s.id));
 end if;
 return result;
end $function$

;
CREATE OR REPLACE FUNCTION public.training_final_portal(p_action text, p_session text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.training_sessions%rowtype;p public.training_participants%rowtype; result jsonb; ranking jsonb; meta jsonb; action text:=p_action; v_now timestamptz:=clock_timestamp();
begin
 select * into s from public.training_sessions where id=p_session for update;
 if not found then raise exception 'Sesi training tidak ditemukan'; end if;
 v_now:=clock_timestamp();
 -- Only the edge's authenticated trainer branch may invoke scoreboard_open.
 if p_action='scoreboard_open' then
   if s.attendance_closed_at is not null then raise exception 'Kegiatan sudah ditutup'; end if;
   if not exists(select 1 from public.training_days where session_id=s.id and day_no=2 and scheduled_date=(v_now at time zone 'Asia/Jakarta')::date) then raise exception 'Scoreboard dibuka pada hari kedua training'; end if;
   if exists(select 1 from public.training_doorprize_rounds where session_id=s.id and state='released') then raise exception 'Tutup ronde game yang masih berlangsung terlebih dahulu'; end if;
   if exists(select 1 from public.training_attempts a join public.training_participants person on person.id=a.participant_id where person.session_id=s.id and a.submitted_at is null) then raise exception 'Masih ada test yang belum dikirim'; end if;
   if s.scoreboard_opened_at is null then
     update public.training_sessions set scoreboard_opened_at=v_now,scoreboard_deadline=v_now+interval '3 minutes' where id=s.id returning * into s;
   end if;
   action:='trainer';
 end if;
 if p_action='scoreboard_claim' then
   if length(coalesce(p_payload->>'token','')) not between 32 and 160 then raise exception 'Identitas peserta tidak valid'; end if;
   select * into p from public.training_participants where id=public.training_participant_identity(s.id,encode(extensions.digest(p_payload->>'token','sha256'),'hex'));
   if not found then raise exception 'Identitas peserta tidak ditemukan'; end if;
   if s.scoreboard_opened_at is null then raise exception 'Scoreboard masih terkunci'; end if;
   if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=2) then raise exception 'Absen masuk hari kedua terlebih dahulu'; end if;
   if v_now<s.scoreboard_deadline then
     update public.training_attendance set checked_out_at=coalesce(checked_out_at,v_now),scoreboard_claimed_at=coalesce(scoreboard_claimed_at,v_now) where participant_id=p.id and day_no=2;
   end if;
   action:='state';
 end if;
 if s.scoreboard_opened_at is not null and p_action in('door_prepare','door_release','door_move','door_submit','door_start') then raise exception 'Rangkaian game sudah selesai'; end if;
 if p_action='check_out' and p_payload->>'day_no'='2' then raise exception 'Gunakan Lihat Scoreboard untuk menyelesaikan kehadiran hari kedua'; end if;
 if p_action='check_in' and p_payload->>'day_no'='2' and s.scoreboard_opened_at is not null and not exists(select 1 from public.training_participants x join public.training_attendance a on a.participant_id=x.id and a.day_no=2 where x.session_id=s.id and x.id=public.training_participant_identity(s.id,encode(extensions.digest(coalesce(p_payload->>'token',''),'sha256'),'hex'))) then raise exception 'Waktu absen masuk hari kedua sudah berakhir'; end if;
 if p_action='door_prepare' then p_payload:=p_payload||'{"is_final":false}'::jsonb; end if;
 result:=public.training_portal(action,p_session,p_payload);
 if p_action='door_state' or p_action='door_board' then return result; end if;
 if s.scoreboard_deadline is not null and clock_timestamp()>=s.scoreboard_deadline and s.scoreboard_snapshot is null then
   ranking:=public.training_final_ranking(s.id);
   update public.training_sessions set scoreboard_snapshot=ranking where id=s.id returning * into s;
 end if;
 meta:=jsonb_build_object('opened_at',s.scoreboard_opened_at,'deadline',s.scoreboard_deadline,'locked',s.scoreboard_opened_at is null,'final',s.scoreboard_snapshot is not null,'server_time',clock_timestamp());
 if action='trainer' then
   result:=result||jsonb_build_object('scoreboard',meta||jsonb_build_object('rows',coalesce(s.scoreboard_snapshot,public.training_final_ranking(s.id))));
 elsif result ? 'participant' then
   if s.scoreboard_snapshot is not null then meta:=meta||jsonb_build_object('rows',s.scoreboard_snapshot); end if;
   result:=result||jsonb_build_object('scoreboard',meta||jsonb_build_object('claimed',exists(select 1 from public.training_attendance where participant_id=(result->'participant'->>'id')::uuid and day_no=2 and scoreboard_claimed_at is not null)));
 end if;
 return result;
end $function$

;
CREATE OR REPLACE FUNCTION public.training_doorprize_service(p_action text, p_session text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.training_sessions%rowtype;p public.training_participants%rowtype;r public.training_doorprize_rounds%rowtype;a public.training_doorprize_responses%rowtype;
 v_id uuid;v_question text;v_options jsonb;v_correct int;v_slot text;v_final boolean;v_now timestamptz;v_auto timestamptz;v_hash text;v_answer int;v_original int;v_question_data jsonb;v_meta jsonb;v_winner uuid;v_elapsed numeric;v_game public.training_game_templates%rowtype;v_eval jsonb;
begin
 select * into s from public.training_sessions where id=p_session for update;
 if not found then raise exception 'Sesi training tidak ditemukan'; end if;
 if p_action='door_prepare' then
   if not s.attendance_enabled or s.attendance_closed_at is not null then raise exception 'Absensi belum aktif atau kegiatan sudah ditutup'; end if;
   v_slot:=p_payload->>'slot';v_final:=coalesce((p_payload->>'is_final')::boolean,false);
   if v_slot not in('opening','closing') or (v_final and v_slot<>'closing') then raise exception 'Pilih sesi awal atau akhir; ronde penutup hanya untuk sesi akhir'; end if;
   if nullif(p_payload->>'game_key','') is not null then
     select * into v_game from public.training_game_templates where game_key=p_payload->>'game_key';
     if not found then raise exception 'Game tidak ditemukan'; end if;
     v_question:=v_game.question;v_options:='["Game","A","B","C"]';v_correct:=0;
   elsif nullif(p_payload->>'bank_question_id','') is not null then
     select question,options,correct_index into v_question,v_options,v_correct from public.training_questions where session_id=s.id and id=(p_payload->>'bank_question_id')::int;
   else v_question:=trim(p_payload->>'question');v_options:=p_payload->'options';v_correct:=(p_payload->>'correct_index')::int; end if;
   if length(coalesce(v_question,'')) not between 8 and 1000 or jsonb_typeof(v_options) is distinct from 'array' then raise exception 'Isi pertanyaan dan empat pilihan jawaban'; end if;
   if jsonb_array_length(v_options)<>4 or v_correct not between 0 and 3 or v_correct is null then raise exception 'Pilih empat opsi dan satu jawaban benar'; end if;
   if exists(select 1 from jsonb_array_elements(v_options) x where jsonb_typeof(x)<>'string' or length(trim(x#>>'{}')) not between 1 and 300) or (select count(distinct x) from jsonb_array_elements(v_options) x)<>4 then raise exception 'Keempat opsi harus terisi dan berbeda'; end if;
   insert into public.training_doorprize_rounds(session_id,sequence,slot,question,options,correct_index,is_final,game_key,game_config,game_solution)
   values(s.id,(select coalesce(max(sequence),0)+1 from public.training_doorprize_rounds where session_id=s.id),v_slot,v_question,v_options,v_correct,v_final,v_game.game_key,v_game.config,v_game.solution) returning * into r;
   return jsonb_build_object('round_id',r.id);
 end if;
 if p_action='door_state' then
   select * into r from public.training_doorprize_rounds where session_id=s.id and state in('released','closed') order by (state='released') desc,sequence desc limit 1;
 else
   v_id:=(p_payload->>'round_id')::uuid;
   select * into r from public.training_doorprize_rounds where session_id=s.id and id=v_id for update;
   if not found then raise exception 'Ronde door prize tidak ditemukan'; end if;
 end if;
 if p_action='door_board' then return coalesce(public.training_doorprize_board(r.id),'{}'); end if;
 if p_action='door_release' then
   if not s.attendance_enabled or s.attendance_closed_at is not null then raise exception 'Absensi belum aktif atau kegiatan sudah ditutup'; end if;
   if r.state<>'draft' then raise exception 'Soal ini sudah pernah diberikan'; end if;
   if exists(select 1 from public.training_doorprize_rounds where session_id=s.id and state='released') then raise exception 'Tutup ronde sebelumnya terlebih dahulu'; end if;
   if exists(select 1 from public.training_doorprize_rounds where session_id=s.id and is_final and state in('released','closed')) then raise exception 'Ronde penutup sudah diberikan; tidak ada ronde tambahan setelah absen akhir'; end if;
   if not exists(select 1 from public.training_days where session_id=s.id and ((day_no=1 and closed_at is not null) or (day_no=2 and scheduled_date=(clock_timestamp() at time zone 'Asia/Jakarta')::date))) then raise exception 'Selesaikan kegiatan hari pertama terlebih dahulu'; end if;
   if not exists(select 1 from public.training_attendance where session_id=s.id and day_no=2 and checked_out_at is null) then raise exception 'Belum ada peserta yang absen masuk hari kedua'; end if;
   if not exists(select 1 from public.training_days where session_id=s.id and day_no=2 and closed_at is null) then raise exception 'Absensi hari kedua sudah ditutup'; end if;
   update public.training_days set checkin_open=r.slot='opening',checkout_open=r.slot='closing' where session_id=s.id and day_no=2;
   update public.training_sessions set doorprize_stage=r.slot where id=s.id;
   update public.training_doorprize_rounds set state='released',released_at=clock_timestamp() where id=r.id returning * into r;
   return public.training_doorprize_board(r.id);
 end if;
 if p_action='door_close' then
   if r.state='closed' then return public.training_doorprize_board(r.id); end if;
   if r.state<>'released' then raise exception 'Soal belum diberikan'; end if;
   select participant_id,elapsed_ms into v_winner,v_elapsed from public.training_doorprize_responses where round_id=r.id and correct and submitted_at is not null order by elapsed_ms,submitted_at,participant_id limit 1;
   update public.training_doorprize_rounds set state='closed',closed_at=clock_timestamp(),winner_participant_id=v_winner,winner_elapsed_ms=v_elapsed where id=r.id;
   update public.training_sessions set doorprize_stage='closed' where id=s.id;
   return public.training_doorprize_board(r.id);
 end if;
 if length(coalesce(p_payload->>'token',''))<32 or length(p_payload->>'token')>160 then raise exception 'Identitas peserta tidak valid'; end if;
 v_hash:=encode(extensions.digest(p_payload->>'token','sha256'),'hex');
 select * into p from public.training_participants where id=public.training_participant_identity(s.id,v_hash);
 if not found then raise exception 'Identitas peserta tidak ditemukan'; end if;
 v_hash:=p.token_hash;
 if r.id is not null then
   v_auto:=r.released_at+interval '5 seconds';v_now:=clock_timestamp();
   select * into a from public.training_doorprize_responses where round_id=r.id and participant_id=p.id;
   if p_action='door_state' and r.state='released' and a.participant_id is null and v_now>=v_auto and s.attendance_closed_at is null and exists(select 1 from public.training_attendance where participant_id=p.id and day_no=2 and checked_out_at is null) then
     insert into public.training_doorprize_responses(round_id,participant_id,started_at,started_manually,revealed_at) values(r.id,p.id,v_auto,false,v_now) returning * into a;
   end if;
   if p_action in('door_start','door_submit','door_move') and a.submitted_at is null then
     if s.attendance_closed_at is not null or r.state<>'released' then raise exception 'Ronde atau kegiatan sudah ditutup'; end if;
     if not exists(select 1 from public.training_attendance where participant_id=p.id and day_no=2 and checked_out_at is null) then raise exception 'Absen masuk hari kedua terlebih dahulu'; end if;
     if a.participant_id is null then
       if p_action in('door_submit','door_move') and v_now<v_auto then raise exception 'Tekan Mulai sebelum menjawab'; end if;
       insert into public.training_doorprize_responses(round_id,participant_id,started_at,started_manually,revealed_at) values(r.id,p.id,least(v_now,v_auto),v_now<v_auto,v_now) returning * into a;
     end if;
     if p_action='door_move' then
       if r.game_key is null then raise exception 'Ronde ini menggunakan pilihan ganda'; end if;
       if r.is_final and not exists(select 1 from public.training_days where session_id=s.id and day_no=2 and checkout_open and closed_at is null) then raise exception 'Absen keluar hari kedua belum dibuka'; end if;
       v_eval:=public.training_game_evaluate(r.game_config,r.game_solution,a.game_progress,p_payload->'move',greatest(extract(epoch from clock_timestamp()-a.started_at)*1000,0));
       v_now:=clock_timestamp();
       update public.training_doorprize_responses set game_progress=v_eval->'progress',penalty_ms=penalty_ms+case when (v_eval->>'wrong')::boolean then 2000 else 0 end where round_id=r.id and participant_id=p.id returning * into a;
       if (v_eval->>'complete')::boolean then
         update public.training_doorprize_responses set submitted_at=v_now,correct=true,elapsed_ms=round(greatest(extract(epoch from v_now-started_at)*1000,0),3)+penalty_ms where round_id=r.id and participant_id=p.id returning * into a;
         if r.is_final then update public.training_attendance set checked_out_at=coalesce(checked_out_at,v_now) where participant_id=p.id and day_no=2; end if;
       end if;
     end if;
     if p_action='door_submit' then
       if r.game_key is not null then raise exception 'Selesaikan tantangan game melalui kontrol permainan'; end if;
       v_answer:=(p_payload->>'answer')::int;
       if v_answer is null or v_answer not between 0 and 3 then raise exception 'Pilih satu jawaban'; end if;
       if r.is_final and not exists(select 1 from public.training_days where session_id=s.id and day_no=2 and checkout_open and closed_at is null) then raise exception 'Absen keluar hari kedua belum dibuka'; end if;
       v_original:=public.training_option_index(v_hash||r.id::text,r.sequence,v_answer);
       v_now:=clock_timestamp();
       update public.training_doorprize_responses set submitted_at=v_now,answer_index=v_answer,correct=v_original=r.correct_index,elapsed_ms=round(greatest(extract(epoch from v_now-started_at)*1000,0),3) where round_id=r.id and participant_id=p.id returning * into a;
       if r.is_final then update public.training_attendance set checked_out_at=coalesce(checked_out_at,v_now) where participant_id=p.id and day_no=2; end if;
     end if;
   end if;
   v_meta:=jsonb_build_object('id',r.id,'sequence',r.sequence,'slot',r.slot,'state',r.state,'is_final',r.is_final,'game_key',r.game_key,'released_at',r.released_at,'auto_start_at',v_auto);
   if a.participant_id is not null and a.submitted_at is null and r.state='released' then
     v_question_data:=jsonb_build_object('round_id',r.id,'question',r.question,'options',(select jsonb_agg(r.options->public.training_option_index(v_hash||r.id::text,r.sequence,i) order by i) from generate_series(0,3) i),'started_at',a.started_at,'started_manually',a.started_manually,'game',case when r.game_key is not null then jsonb_build_object('key',r.game_key,'config',r.game_config,'progress',a.game_progress,'penalty_ms',a.penalty_ms) end);
   end if;
 end if;
 return jsonb_build_object('server_time',clock_timestamp(),'doorprize_current',v_meta,'doorprize_question',v_question_data,
   'doorprize_attempts',(select coalesce(jsonb_agg(jsonb_build_object('round_id',x.id,'sequence',x.sequence,'slot',x.slot,'is_final',x.is_final,'started_at',y.started_at,'submitted_at',y.submitted_at,'correct',y.correct,'elapsed_ms',y.elapsed_ms,'penalty_ms',y.penalty_ms,'game_key',x.game_key) order by x.sequence),'[]') from public.training_doorprize_responses y join public.training_doorprize_rounds x on x.id=y.round_id where y.participant_id=p.id));
end $function$

;
