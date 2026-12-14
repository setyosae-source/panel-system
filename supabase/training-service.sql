-- Isolated training API. Only the Edge Function's service role can call it.
-- All participant writes and phase changes serialize on the session row.
begin;
create unique index if not exists training_participant_token_idx on public.training_participants(token_hash);
create index if not exists training_participant_session_idx on public.training_participants(session_id);
update public.training_sessions set join_code=upper(substr(encode(extensions.gen_random_bytes(8),'hex'),1,8)) where join_code is null;
create or replace function public.training_option_index(p_hash text,p_id int,p_answer int)
returns int language sql immutable security invoker set search_path='' as $$
 select i from generate_series(0,3) i where p_answer between 0 and 3 order by encode(extensions.digest(p_hash||':'||p_id::text||':'||i::text,'sha256'),'hex') offset p_answer limit 1
$$;
revoke all on function public.training_option_index(text,int,int) from public,anon,authenticated;
grant execute on function public.training_option_index(text,int,int) to service_role;
create or replace function public.training_service(p_action text,p_session text,p_payload jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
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
   -- Reopening a finished session preserves immutable participant attempts.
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
   if s.phase not in ('closed','pre') then raise exception 'Pendaftaran peserta sudah ditutup'; end if;
   if p_payload->>'join_code' is distinct from s.join_code then raise exception 'Kode bergabung tidak sesuai'; end if;
   if length(trim(coalesce(p_payload->>'name',''))) not between 2 and 100 or length(trim(coalesce(p_payload->>'department',''))) not between 1 and 100 then raise exception 'Isi nama dan bagian dengan benar'; end if;
   insert into public.training_participants(session_id,name,department,token_hash) values(s.id,trim(p_payload->>'name'),trim(p_payload->>'department'),v_hash) returning * into p;
 end if;
 if p.id is null then raise exception 'Identitas peserta tidak ditemukan. Daftar melalui QR trainer'; end if;
 if p_action='start' then
   if s.phase not in ('pre','post') then raise exception 'Test belum dibuka oleh trainer'; end if;
   if s.phase='post' and not exists(select 1 from public.training_attempts where participant_id=p.id and phase='pre' and submitted_at is not null) then raise exception 'Selesaikan pre-test terlebih dahulu'; end if;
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
end $$;
revoke all on function public.training_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.training_service(text,text,jsonb) to service_role;
revoke all on public.training_sessions,public.training_questions,public.training_participants,public.training_attempts,public.training_trainer_logins from anon,authenticated;
grant all on public.training_sessions,public.training_questions,public.training_participants,public.training_attempts,public.training_trainer_logins to service_role;
commit;
