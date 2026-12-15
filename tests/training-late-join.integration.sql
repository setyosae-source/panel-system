begin;
do $test$
declare
 sid text:='late-join-check-'||gen_random_uuid()::text;
 tok text:=gen_random_uuid()::text||gen_random_uuid()::text;
 tok2 text:=gen_random_uuid()::text||gen_random_uuid()::text;
 doc jsonb; pid uuid; roundid uuid; answer jsonb; denied boolean:=false; saved timestamptz;
begin
 insert into public.training_sessions(id,title,customer,project_no,phase,join_code,attendance_enabled)
 values(sid,'Late join verification','Isolated test','TEST','post','LATECHECK',true);
 insert into public.training_days(session_id,day_no,scheduled_date,checkout_open) values(sid,1,current_date,true),(sid,2,current_date+1,false);
 insert into public.training_questions(session_id,id,topic,slide,question,options,correct_index) values(sid,1,'Verification',1,'Which answer is correct?','["Correct","Wrong B","Wrong C","Wrong D"]',0);
 begin
  perform public.training_portal('register',sid,jsonb_build_object('token',tok,'name','Test late','department','Verification','join_code','WRONG'));
 exception when others then denied:=true; end;
 if not denied then raise exception 'Wrong join code accepted'; end if;
 doc:=public.training_portal('register',sid,jsonb_build_object('token',tok,'name','Test late','department','Verification','join_code','LATECHECK'));
 pid:=(doc->'participant'->>'id')::uuid;
 if exists(select 1 from public.training_attempts where participant_id=pid) then raise exception 'Registration fabricated an attempt'; end if;
 denied:=false;
 begin perform public.training_portal('start',sid,jsonb_build_object('token',tok)); exception when others then denied:=true; end;
 if not denied then raise exception 'Attendance requirement bypassed'; end if;
 doc:=public.training_portal('check_in',sid,jsonb_build_object('token',tok,'day_no',1));
 doc:=public.training_portal('start',sid,jsonb_build_object('token',tok));
 if jsonb_array_length(doc->'questions')<>1 then raise exception 'Post-test not available'; end if;
 select started_at into saved from public.training_attempts where participant_id=pid and phase='post';
 select jsonb_build_object('1',i) into answer from generate_series(0,3) i where public.training_option_index((select token_hash from public.training_participants where id=pid),1,i)=0;
 doc:=public.training_portal('submit',sid,jsonb_build_object('token',tok,'phase','post','answers',answer));
 if (select score from public.training_attempts where participant_id=pid and phase='post' and started_at=saved)<>100 then raise exception 'Post-test grading failed'; end if;
 if exists(select 1 from public.training_attempts where participant_id=pid and phase='pre') then raise exception 'Pre-test fabricated'; end if;
 if not exists(select 1 from public.training_attendance where participant_id=pid and day_no=1 and checked_out_at is not null) then raise exception 'Post-test checkout failed'; end if;
 begin perform public.training_portal('start',sid,jsonb_build_object('token',tok)); exception when others then null; end;
 if (select count(*) from public.training_attempts where participant_id=pid)<>1 or (select score from public.training_attempts where participant_id=pid and phase='post' and started_at=saved)<>100 then raise exception 'Duplicate start changed saved result'; end if;
 update public.training_sessions set phase='finished' where id=sid;
 update public.training_days set closed_at=now(),checkout_open=false where session_id=sid and day_no=1;
 update public.training_days set checkin_open=true where session_id=sid and day_no=2;
 doc:=public.training_portal('register',sid,jsonb_build_object('token',tok2,'name','Test game only','department','Verification','join_code','LATECHECK'));
 pid:=(doc->'participant'->>'id')::uuid;
 perform public.training_portal('check_in',sid,jsonb_build_object('token',tok2,'day_no',2));
 doc:=public.training_doorprize_service('door_prepare',sid,jsonb_build_object('slot','opening','game_key','circuit'));
 roundid:=(doc->>'round_id')::uuid;
 perform public.training_doorprize_service('door_release',sid,jsonb_build_object('round_id',roundid));
 doc:=public.training_portal('door_start',sid,jsonb_build_object('token',tok2,'round_id',roundid));
 if doc->'doorprize_question'->'game'->>'key' is distinct from 'circuit' then raise exception 'Game-only participant cannot start game'; end if;
 if exists(select 1 from public.training_attempts where participant_id=pid) then raise exception 'Game fabricated pre/post attempts'; end if;
 update public.training_sessions set attendance_closed_at=now() where id=sid;
 denied:=false;
 begin perform public.training_portal('register',sid,jsonb_build_object('token',gen_random_uuid()::text||gen_random_uuid()::text,'name','Test closed','department','Verification','join_code','LATECHECK')); exception when others then denied:=true; end;
 if not denied then raise exception 'Closed event allowed registration'; end if;
end $test$;
rollback;
select 'PASS: late post-test registration, real attendance, scoring, no fabricated pre-test, no retakes, game-only participant, join-code and closed-event guards; all fixtures rolled back' as verification;