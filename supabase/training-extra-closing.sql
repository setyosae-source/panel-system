begin;
create table public.training_extra_tests (
 id text primary key,session_id text not null references public.training_sessions(id),title text not null,
 status text not null default 'draft' check(status in ('draft','open','closed')),duration_minutes integer not null default 5 check(duration_minutes between 1 and 30),
 opened_at timestamptz,closed_at timestamptz,created_at timestamptz not null default now()
);
create table public.training_extra_questions (
 test_id text not null references public.training_extra_tests(id),id integer not null check(id between 1 and 5),question text not null,
 options jsonb not null check(jsonb_typeof(options)='array' and jsonb_array_length(options)=4),correct_index integer not null check(correct_index between 0 and 3),primary key(test_id,id)
);
create table public.training_extra_attempts (
 test_id text not null references public.training_extra_tests(id),participant_id uuid not null references public.training_participants(id),
 started_at timestamptz not null default now(),deadline timestamptz not null,submitted_at timestamptz,
 answers jsonb not null default '{}' check(jsonb_typeof(answers)='object'),score numeric,auto_submitted boolean not null default false,primary key(test_id,participant_id)
);
alter table public.training_extra_tests enable row level security;
alter table public.training_extra_questions enable row level security;
alter table public.training_extra_attempts enable row level security;
revoke all on public.training_extra_tests,public.training_extra_questions,public.training_extra_attempts from public,anon,authenticated;
grant all on public.training_extra_tests,public.training_extra_questions,public.training_extra_attempts to service_role;
insert into public.training_extra_tests(id,session_id,title) values('closing-20261216','skpi-i7267','Tes Penutup Tambahan');
insert into public.training_extra_questions(test_id,id,question,options,correct_index) values
('closing-20261216',1,'Satu string terdiri dari 54 sel baterai VRLA yang disusun seri. Tegangan floating sesuai ketentuan produsen adalah 2,27 V/cell. Berapa setting floating satu string?','["108 V","122,58 V","135 V","250 V"]',1),
('closing-20261216',2,'Kapasitas string baterai 250 Ah. Produsen menetapkan batas arus pengisian 0,1C. Berapa setting batas arus pengisian baterainya?','["2,5 A","25 A","54 A","250 A"]',1),
('closing-20261216',3,'UPS online sedang menyuplai beban melalui inverter. Sumber AC rectifier kemudian padam, sementara baterai dalam kondisi siap. Bagaimana aliran daya untuk mempertahankan suplai beban?','["Baterai → rectifier → beban","Baterai → inverter → beban","Baterai → bypass → beban","Rectifier → baterai → beban"]',1),
('closing-20261216',4,'Inverter mengalami gangguan. Jalur static bypass tersedia, tegangannya normal, dan seluruh syarat transfer terpenuhi. Apa fungsi static bypass pada kondisi tersebut?','["Mengisi baterai menggantikan rectifier","Mengubah tegangan DC baterai menjadi AC","Menyalurkan sumber AC bypass ke beban","Menaikkan kapasitas baterai"]',2),
('closing-20261216',5,'Pada sistem DC, tegangan floating baterai lebih tinggi daripada tegangan yang diizinkan untuk beban. Apa fungsi dropper diode yang dipasang pada jalur menuju beban?','["Menaikkan tegangan baterai","Menurunkan tegangan menuju beban agar sesuai rentang yang dipersyaratkan","Mengubah tegangan DC menjadi AC","Menambah kapasitas Ah baterai"]',1);
create function public.training_extra_grade(p_test text,p_participant uuid,p_answers jsonb) returns numeric language sql stable set search_path='' as $$
 select count(*) filter(where public.training_option_index(p.token_hash,100000+q.id,(p_answers->>q.id::text)::integer)=q.correct_index)*20
 from public.training_extra_questions q cross join public.training_participants p where q.test_id=p_test and p.id=p_participant
$$;
revoke all on function public.training_extra_grade(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.training_extra_grade(text,uuid,jsonb) to service_role;
create function public.training_extra_service(p_action text,p_session text,p_payload jsonb default '{}') returns jsonb language plpgsql set search_path='' as $$
declare t public.training_extra_tests%rowtype;p public.training_participants%rowtype;a public.training_extra_attempts%rowtype;
 v_answers jsonb;v_hash text;result jsonb;qs jsonb;rows jsonb;
begin
 if p_action not in ('state','start','save','submit','trainer','open','close') then raise exception 'Aksi tidak valid';end if;
 select * into t from public.training_extra_tests where session_id=p_session and id='closing-20261216' for update;
 if not found then return jsonb_build_object('available',false,'server_time',clock_timestamp());end if;
 -- Trainer actions are authenticated by the edge function; this RPC is service-only.
 if p_action not in ('trainer','open','close') then
  if length(coalesce(p_payload->>'token','')) not between 32 and 160 then raise exception 'Silakan masuk sebagai peserta';end if;
  v_hash:=encode(extensions.digest(p_payload->>'token','sha256'),'hex');
  select * into p from public.training_participants where id=public.training_participant_identity(p_session,v_hash) and session_id=p_session;
  if not found then raise exception 'Identitas peserta tidak ditemukan';end if;
 end if;
 -- Only this additional test is finalized. Original tests, attendance and games are untouched.
 update public.training_extra_attempts x set submitted_at=x.deadline,auto_submitted=true,score=public.training_extra_grade(x.test_id,x.participant_id,x.answers)
 where x.test_id=t.id and x.submitted_at is null and x.deadline<=clock_timestamp();
 if p_action='open' then
  if t.status<>'draft' then raise exception 'Tes tambahan sudah pernah dibuka';end if;
  update public.training_extra_tests set status='open',opened_at=clock_timestamp() where id=t.id returning * into t;
 elsif p_action='close' then
  if t.status<>'open' then raise exception 'Tes tambahan belum dibuka';end if;
  update public.training_extra_tests set status='closed',closed_at=clock_timestamp() where id=t.id returning * into t;
 end if;
 result:=jsonb_build_object('available',true,'server_time',clock_timestamp(),'test',jsonb_build_object('id',t.id,'title',t.title,'status',t.status,'duration_minutes',t.duration_minutes,'question_count',5,'opened_at',t.opened_at));
 if p_action in ('trainer','open','close') then
  select coalesce(jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'department',x.department,
    'started_at',y.started_at,'deadline',y.deadline,'submitted_at',y.submitted_at,'score',y.score,'auto_submitted',y.auto_submitted,
    'answered',coalesce((select count(*) from jsonb_object_keys(y.answers)),0),
    'elapsed_ms',case when y.submitted_at is not null then extract(epoch from y.submitted_at-y.started_at)*1000 end,
    'per_question',case when y.submitted_at is not null then (select jsonb_agg(jsonb_build_object('id',q.id,'answered',y.answers ? q.id::text,'correct',coalesce(public.training_option_index(x.token_hash,100000+q.id,(y.answers->>q.id::text)::integer)=q.correct_index,false)) order by q.id) from public.training_extra_questions q where q.test_id=t.id) end
   ) order by (y.submitted_at is not null) desc,y.score desc nulls last,(y.submitted_at-y.started_at) asc nulls last,lower(x.name)),'[]') into rows
   from public.training_participants x left join public.training_extra_attempts y on y.participant_id=x.id and y.test_id=t.id where x.session_id=p_session;
  return result||jsonb_build_object('participants',rows,'questions',(select jsonb_agg(jsonb_build_object('id',id,'question',question,'options',options,'correct_index',correct_index) order by id) from public.training_extra_questions where test_id=t.id));
 end if;
 if p_action='start' then
  if t.status<>'open' then raise exception 'Tes tambahan belum dibuka atau penerimaan sudah ditutup';end if;
  insert into public.training_extra_attempts(test_id,participant_id,deadline) values(t.id,p.id,now()+make_interval(mins=>t.duration_minutes)) on conflict do nothing;
 end if;
 select * into a from public.training_extra_attempts where test_id=t.id and participant_id=p.id for update;
 if p_action in ('save','submit') then
  if a.participant_id is null then raise exception 'Tekan Mulai Tes terlebih dahulu';end if;
  if a.submitted_at is null then
   if clock_timestamp()>=a.deadline then
    update public.training_extra_attempts set submitted_at=deadline,auto_submitted=true,score=public.training_extra_grade(t.id,p.id,answers) where test_id=t.id and participant_id=p.id returning * into a;
   else
    v_answers:=p_payload->'answers';
    if jsonb_typeof(v_answers) is distinct from 'object' then raise exception 'Jawaban tidak valid';end if;
    if exists(select 1 from jsonb_each(v_answers) v where v.key not in ('1','2','3','4','5') or v.value::text not in ('0','1','2','3')) then raise exception 'Pilihan jawaban tidak valid';end if;
    update public.training_extra_attempts set answers=v_answers,submitted_at=case when p_action='submit' then clock_timestamp() end,score=case when p_action='submit' then public.training_extra_grade(t.id,p.id,v_answers) end where test_id=t.id and participant_id=p.id returning * into a;
   end if;
  end if;
 end if;
 if a.participant_id is not null and a.submitted_at is null then
  select jsonb_agg(jsonb_build_object('id',q.id,'question',q.question,'options',(select jsonb_agg(q.options->public.training_option_index(p.token_hash,100000+q.id,i) order by i) from generate_series(0,3) i)) order by q.id) into qs from public.training_extra_questions q where q.test_id=t.id;
 end if;
 return result||jsonb_build_object('attempt',case when a.participant_id is not null then to_jsonb(a)-'participant_id' else null end,'questions',coalesce(qs,'[]'::jsonb));
end $$;
revoke all on function public.training_extra_service(text,text,jsonb) from public,anon,authenticated;
grant execute on function public.training_extra_service(text,text,jsonb) to service_role;
commit;
