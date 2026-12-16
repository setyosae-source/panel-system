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
     if not exists(select 1 from public.training_days where session_id=s.id and day_no=2 and checkout_open and closed_at is null) then raise exception 'Buka absen keluar Hari 2 terlebih dahulu'; end if;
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
 if p_action='check_out' and p_payload->>'day_no'='2' then raise exception 'Tekan Lihat Hasil Akhir Scoreboard untuk mencatat absen keluar Hari 2'; end if;
 if p_action='attendance_window' and p_payload->>'day_no'='2' and s.scoreboard_opened_at is not null then raise exception 'Penilaian akhir sudah dibuka; jangan ubah jendela absensi'; end if;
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
   if s.scoreboard_snapshot is not null then meta:=meta||jsonb_build_object('rows',s.scoreboard_snapshot); end if;
   result:=result||jsonb_build_object('scoreboard',meta);
 elsif result ? 'participant' then
   if s.scoreboard_snapshot is not null then meta:=meta||jsonb_build_object('rows',s.scoreboard_snapshot); end if;
   result:=result||jsonb_build_object('scoreboard',meta||jsonb_build_object('claimed',exists(select 1 from public.training_attendance where participant_id=(result->'participant'->>'id')::uuid and day_no=2 and scoreboard_claimed_at is not null)));
 end if;
 return result;
end $function$;