create or replace function public.training_attendance_summary(p_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
with facts as (
 select
 exists(select 1 from public.training_attendance where participant_id=p_id and day_no=1) as in1,
 exists(select 1 from public.training_attendance where participant_id=p_id and day_no=1 and checked_out_at is not null) as out1,
 exists(select 1 from public.training_attendance where participant_id=p_id and day_no=2) as in2,
 exists(select 1 from public.training_attendance where participant_id=p_id and day_no=2 and checked_out_at is not null) as out2,
 exists(select 1 from public.training_attempts where participant_id=p_id and phase='pre' and submitted_at is not null) as pre_done,
 exists(select 1 from public.training_attempts where participant_id=p_id and phase='post' and submitted_at is not null) as post_done,
 exists(select 1 from public.training_doorprize_responses a join public.training_doorprize_rounds r on r.id=a.round_id where a.participant_id=p_id and r.slot='opening' and a.submitted_at is not null) as opening_done,
 exists(select 1 from public.training_doorprize_responses a join public.training_doorprize_rounds r on r.id=a.round_id where a.participant_id=p_id and r.is_final and a.submitted_at is not null) as closing_done,
 exists(select 1 from public.training_attendance a join public.training_days d using(session_id,day_no)
   where a.participant_id=p_id and d.scheduled_date is not null and
   ((a.checked_in_at at time zone 'Asia/Jakarta')::date<>d.scheduled_date or
    (a.checked_out_at is not null and (a.checked_out_at at time zone 'Asia/Jakarta')::date<>d.scheduled_date))) as date_mismatch
)
select to_jsonb(f)||jsonb_build_object(
 'complete',in1 and out1 and in2 and out2 and pre_done and post_done  and not date_mismatch,
 'status',case when date_mismatch then 'Perlu verifikasi tanggal' when in1 and out1 and in2 and out2 and pre_done and post_done  then 'Lengkap' when in1 and out1 and in2 and out2 then 'Absensi lengkap; assessment belum lengkap' else 'Belum lengkap' end,
 'doorprize',(select coalesce(jsonb_agg(jsonb_build_object('round_id',r.id,'sequence',r.sequence,'slot',r.slot,'is_final',r.is_final,'correct',a.correct,'elapsed_ms',a.elapsed_ms,'penalty_ms',a.penalty_ms,'submitted_at',a.submitted_at) order by r.sequence),'[]') from public.training_doorprize_responses a join public.training_doorprize_rounds r on r.id=a.round_id where a.participant_id=p_id),
 'records',(select coalesce(jsonb_agg(jsonb_build_object('day_no',day_no,'checked_in_at',checked_in_at,'checked_out_at',checked_out_at) order by day_no),'[]') from public.training_attendance where participant_id=p_id)
) from facts f
$$;

create or replace function public.training_portal(p_action text,p_session text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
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
         if not d.checkin_open or d.closed_at is not null then raise exception 'Absen masuk hari % belum dibuka oleh trainer',v_day; end if;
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
end $$;