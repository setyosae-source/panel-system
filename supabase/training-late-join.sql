-- Apply after training-service.sql, training-attendance.sql and training-games.sql.
-- Preserve missing pre-test results; attendance and trainer release remain required.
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
 if p_action='public' then
   return result||jsonb_build_object('question_count',(select count(*) from public.training_questions where session_id=s.id));
 end if;
 if length(coalesce(p_payload->>'token',''))<32 or length(p_payload->>'token')>160 then raise exception 'Identitas peserta tidak valid'; end if;
 v_hash:=encode(extensions.digest(p_payload->>'token','sha256'),'hex');
 select * into p from public.training_participants where session_id=s.id and token_hash=v_hash;
 if p_action='register' and p.id is null then
   if s.attendance_closed_at is not null or (s.phase='finished' and not s.attendance_enabled) then raise exception 'Pendaftaran peserta sudah ditutup'; end if;
   if p_payload->>'join_code' is distinct from s.join_code then raise exception 'Kode bergabung tidak sesuai'; end if;
   if length(trim(coalesce(p_payload->>'name',''))) not between 2 and 100 or length(trim(coalesce(p_payload->>'department',''))) not between 1 and 100 then raise exception 'Isi nama dan bagian dengan benar'; end if;
   insert into public.training_participants(session_id,name,department,token_hash) values(s.id,trim(p_payload->>'name'),trim(p_payload->>'department'),v_hash) returning * into p;
 end if;
 if p.id is null then raise exception 'Identitas peserta tidak ditemukan. Daftar melalui QR trainer'; end if;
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
end $function$;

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
   select * into p from public.training_participants where session_id=s.id and token_hash=v_hash;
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
         if d.closed_at is not null or not (d.checkin_open or (v_day=1 and s.phase='post' and d.checkout_open)) then raise exception 'Absen masuk hari % belum dibuka oleh trainer',v_day; end if;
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
 select coalesce(jsonb_agg(jsonb_build_object('day_no',g.day_no,'scheduled_date',x.scheduled_date,'checkin_open',coalesce(x.checkin_open,false),'checkout_open',coalesce(x.checkout_open,false),'closed_at',x.closed_at) order by g.day_no),'[]') into day_rows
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
end $function$;
