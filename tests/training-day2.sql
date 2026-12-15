begin;
do $$
declare s text:='qa-day2-'||gen_random_uuid();token text:=repeat('q',64);pid uuid; r jsonb; before_time timestamptz; deadline_time timestamptz; rid uuid;failed boolean;
begin
 insert into public.training_sessions(id,title,customer,project_no,phase,attendance_enabled,join_code) values(s,'QA Training','QA','QA','closed',true,'QATEST');
 insert into public.training_days(session_id,day_no,scheduled_date) values(s,1,(clock_timestamp() at time zone 'Asia/Jakarta')::date-1),(s,2,(clock_timestamp() at time zone 'Asia/Jakarta')::date);
 insert into public.training_participants(session_id,name,department,token_hash) values(s,'QA Participant','QA',encode(extensions.digest(token,'sha256'),'hex')) returning id into pid;
 r:=public.training_final_portal('state',s,jsonb_build_object('token',token));
 if exists(select 1 from public.training_attendance where participant_id=pid) then raise exception 'Login silently recorded attendance'; end if;
 if not (r->'session'->'days'->1->>'self_checkin')::boolean then raise exception 'Day2 button unavailable'; end if;
 if r->'scoreboard' ? 'rows' then raise exception 'Locked ranking leaked'; end if;
 r:=public.training_final_portal('door_prepare',s,'{"slot":"opening","game_key":"alarm","is_final":true}');
 select id into rid from public.training_doorprize_rounds where session_id=s;
 failed:=false;
 begin perform public.training_final_portal('door_release',s,jsonb_build_object('round_id',rid));exception when others then failed:=true;end;
 if not failed then raise exception 'Released without checked-in participants'; end if;
 r:=public.training_final_portal('check_in',s,jsonb_build_object('token',token,'day_no',2));
 select checked_in_at into before_time from public.training_attendance where participant_id=pid and day_no=2;
 perform public.training_final_portal('check_in',s,jsonb_build_object('token',token,'day_no',2));
 if before_time is distinct from (select checked_in_at from public.training_attendance where participant_id=pid and day_no=2) then raise exception 'Check-in timestamp changed'; end if;
 perform public.training_final_portal('door_release',s,jsonb_build_object('round_id',rid));
 perform public.training_final_portal('door_close',s,jsonb_build_object('round_id',rid));
 r:=public.training_final_portal('scoreboard_open',s,'{}');
 select scoreboard_deadline into deadline_time from public.training_sessions where id=s;
 perform public.training_final_portal('scoreboard_open',s,'{}');
 if deadline_time is distinct from (select scoreboard_deadline from public.training_sessions where id=s) then raise exception 'Window reopened'; end if;
 r:=public.training_final_portal('scoreboard_claim',s,jsonb_build_object('token',token));
 if not (r->'scoreboard'->>'claimed')::boolean then raise exception 'Claim missing'; end if;
 if r->'scoreboard' ? 'rows' then raise exception 'Final ranking revealed before deadline'; end if;
 select checked_out_at into before_time from public.training_attendance where participant_id=pid and day_no=2;
 perform public.training_final_portal('scoreboard_claim',s,jsonb_build_object('token',token));
 if before_time is distinct from (select checked_out_at from public.training_attendance where participant_id=pid and day_no=2) then raise exception 'Claim timestamp changed'; end if;
 update public.training_sessions set scoreboard_deadline=clock_timestamp()-interval '1 second' where id=s;
 r:=public.training_final_portal('state',s,jsonb_build_object('token',token));
 if not (r->'scoreboard'->>'final')::boolean or jsonb_array_length(r->'scoreboard'->'rows')<>1 then raise exception 'Final ranking missing participant'; end if;
 if (r->'scoreboard'->'rows'->0->>'attendance_points')::int<>200 then raise exception 'Attendance points wrong'; end if;
 if r->'scoreboard'->'rows'->0->>'pre_score' is not null then raise exception 'Missing pre converted to zero'; end if;
 -- A late click must never fill checkout or claim.
 insert into public.training_participants(session_id,name,department,token_hash) values(s,'QA Late','QA',encode(extensions.digest(repeat('l',64),'sha256'),'hex')) returning id into pid;
 insert into public.training_attendance(participant_id,session_id,day_no) values(pid,s,2);
 perform public.training_final_portal('scoreboard_claim',s,jsonb_build_object('token',repeat('l',64)));
 if exists(select 1 from public.training_attendance where participant_id=pid and (checked_out_at is not null or scoreboard_claimed_at is not null)) then raise exception 'Late click earned attendance'; end if;
 -- Access to the old checkout path must not bypass the scoreboard window.
 failed:=false;begin perform public.training_final_portal('check_out',s,jsonb_build_object('token',token,'day_no',2));exception when others then failed:=true;end;
 if not failed then raise exception 'Manual checkout bypass'; end if;
 raise notice 'PASS: manual day2 checkin, immutable timestamps, game gate, 3-minute window, no early reveal, incomplete retained, late claim rejected';
end $$;
rollback;
select 'PASS: QA transaction rolled back' result;
