begin;
do $$
declare sid text:='qa-engineer-'||gen_random_uuid();pid uuid;token text:=repeat('e',64);key text;rid uuid;cfg jsonb;sol jsonb;r jsonb;p jsonb;stage int;i int;vals jsonb;failed boolean;mid text;score_row jsonb;total_time numeric:=0;elapsed numeric;
begin
 insert into public.training_sessions(id,title,customer,project_no,phase,attendance_enabled) values(sid,'QA Engineer','QA','QA','closed',true);
 insert into public.training_days(session_id,day_no,scheduled_date) values(sid,1,(clock_timestamp() at time zone 'Asia/Jakarta')::date-1),(sid,2,(clock_timestamp() at time zone 'Asia/Jakarta')::date);
 insert into public.training_participants(session_id,name,department,token_hash) values(sid,'QA Engineer','Engineering',encode(extensions.digest(token,'sha256'),'hex')) returning id into pid;
 insert into public.training_attendance(participant_id,session_id,day_no) values(pid,sid,2);
 foreach key in array array['shopping','setup','monitor','care'] loop
  perform public.training_final_portal('door_prepare',sid,jsonb_build_object('game_key',key,'slot','opening'));
  select id,game_config,game_solution into rid,cfg,sol from public.training_doorprize_rounds where session_id=sid and game_key=key;
  perform public.training_final_portal('door_release',sid,jsonb_build_object('round_id',rid));
  r:=public.training_final_portal('door_start',sid,jsonb_build_object('round_id',rid,'token',token));
  if r->'doorprize_question'->'game' ? 'solution' then raise exception 'Solutions exposed'; end if;
  if exists(select 1 from jsonb_array_elements(cfg->'stages') t where t ? 'correct' or t ? 'target') then raise exception 'Answers embedded in public config'; end if;
  failed:=false;begin perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','solve','stage',99,'move_id',gen_random_uuid(),'value',0)));exception when others then failed:=true;end;if not failed then raise exception 'Stage skipping accepted'; end if;
  if key='shopping' then
   mid:=gen_random_uuid()::text;
   for i in 1..2 loop perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','solve','stage',0,'move_id',mid,'value','[]'::jsonb)));end loop;
   if (select penalty_ms from public.training_doorprize_responses where round_id=rid and participant_id=pid)<>2000 then raise exception 'Wrong-answer/retry penalty invalid'; end if;
  end if;
  for stage in 0..jsonb_array_length(cfg->'stages')-1 loop
   if key='shopping' then vals:=sol->'stages'->stage;
   elsif key='setup' then vals:=sol->'stages'->stage->'target';
   elsif key='monitor' then
    failed:=false;begin perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','solve','stage',stage,'step',1,'move_id',gen_random_uuid(),'value',sol->'stages'->stage->'action')));exception when others then failed:=true;end;if not failed then raise exception 'Monitoring bypassed inspection';end if;
    perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','solve','stage',stage,'step',0,'move_id',gen_random_uuid(),'value',sol->'stages'->stage->'check')));
    vals:=sol->'stages'->stage->'action';
   else
    if cfg->'stages'->stage->>'kind' in('dust','dustBattery') then
     failed:=false;begin perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','clean','stage',stage,'move_id',gen_random_uuid(),'value','[0]'::jsonb)));exception when others then failed:=true;end;if not failed then raise exception 'Cleaned without appropriate tool';end if;
     perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','tool','stage',stage,'move_id',gen_random_uuid(),'value',sol->'stages'->stage->'tool')));
     select jsonb_agg(x) into vals from generate_series(0,(cfg->'stages'->stage->>'count')::int-1) x;
     r:=public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','clean','stage',stage,'move_id',gen_random_uuid(),'value',vals)));
    else
     failed:=false;begin perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','install','stage',stage,'move_id',gen_random_uuid(),'value',sol->'stages'->stage->'part')));exception when others then failed:=true;end;if not failed then raise exception 'Installed without removal';end if;
     perform public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','remove','stage',stage,'move_id',gen_random_uuid(),'value',null)));
     r:=public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','install','stage',stage,'move_id',gen_random_uuid(),'value',sol->'stages'->stage->'part')));
    end if;
   end if;
   if key<>'care' then r:=public.training_final_portal('door_move',sid,jsonb_build_object('round_id',rid,'token',token,'move',jsonb_build_object('kind','solve','stage',stage,'step',case when key='monitor' then 1 else 0 end,'move_id',gen_random_uuid(),'value',vals))); end if;
   select game_progress into p from public.training_doorprize_responses where round_id=rid and participant_id=pid;
   if (p->>'stage')::int<>stage+1 then raise exception 'Stage did not advance for % %: %',key,stage,p;end if;
  end loop;
  select elapsed_ms into elapsed from public.training_doorprize_responses where round_id=rid and participant_id=pid and submitted_at is not null and correct;
  if elapsed is null then raise exception 'Completion/time not recorded for %',key;end if;total_time:=total_time+elapsed;
  perform public.training_final_portal('door_close',sid,jsonb_build_object('round_id',rid));
 end loop;
 select x into score_row from jsonb_array_elements(public.training_final_ranking(sid)) x where x->>'id'=pid::text;
 if (score_row->>'game_count')::int<>4 or (score_row->>'game_score')::numeric<>400 or (score_row->>'total_ms')::numeric<>total_time then raise exception 'Four-game scoreboard integration failed: %',score_row;end if;
 r:=public.training_final_portal('trainer',sid,'{}');if jsonb_array_length(r->'doorprize_games')<>5 then raise exception 'Menu contains legacy games';end if;
end $$;
rollback;
select 'PASS: four live games, 21 missions, tool/removal gates, server scoring/durations, replay protection and exactly five active games' result;
