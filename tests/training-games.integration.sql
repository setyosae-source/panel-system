begin;
insert into public.training_sessions(id,title,customer,project_no,phase,duration_minutes,join_code,attendance_enabled)
values('e2e-games-qa','Day 2 QA','QA','QA','closed',26,'GAMEQA',true);
insert into public.training_days(session_id,day_no,scheduled_date,closed_at,checkin_open)
values('e2e-games-qa',1,current_date-1,now(),false),('e2e-games-qa',2,current_date,null,true);
do $qa$
declare token text:=repeat('qa-game-participant',3); p uuid; d jsonb; rid uuid; g record; value jsonb; first_time timestamptz; move jsonb; state jsonb;idx int; old_value jsonb;stage_idx int;
begin
 d:=public.training_portal('register','e2e-games-qa',jsonb_build_object('token',token,'name','Game QA','department','QA','join_code','GAMEQA'));p:=(d->'participant'->>'id')::uuid;
 perform public.training_portal('check_in','e2e-games-qa',jsonb_build_object('token',token,'day_no',2));
 for g in select * from public.training_game_templates order by case game_key when 'generator' then 1 when 'circuit' then 2 when 'components' then 3 when 'power_path' then 4 when 'alarm' then 5 else 6 end loop
  d:=public.training_doorprize_service('door_prepare','e2e-games-qa',jsonb_build_object('game_key',g.game_key,'slot',g.slot,'is_final',g.game_key='load_priority'));rid:=(d->>'round_id')::uuid;
  perform public.training_portal('door_release','e2e-games-qa',jsonb_build_object('round_id',rid));
  d:=public.training_portal('door_state','e2e-games-qa',jsonb_build_object('token',token));
  if d->'doorprize_question'<>'null'::jsonb or d::text like '%game_solution%' then raise exception 'Game leaked before start'; end if;
  d:=public.training_portal('door_start','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid));
  if d->'doorprize_question'->'game'->'config'->>'kind'<>g.game_key then raise exception 'Wrong game'; end if;
  if d::text like '%game_solution%' or d::text like '%"solution"%' then raise exception 'Game solution leaked'; end if;
  begin perform public.training_portal('door_submit','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'answer',0));raise exception 'MCQ bypass allowed';
  exception when others then if sqlerrm not like '%Selesaikan tantangan game%' then raise; end if; end;
  if g.game_key='generator' then
   -- Cap rotation speed even if a client submits fabricated rapid turns.
   update public.training_doorprize_responses set started_at=clock_timestamp() where round_id=rid;
   d:=public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move','{"kind":"crank","seq":1,"turns":3}'::jsonb));
   if (select (game_progress->>'turns')::int from public.training_doorprize_responses where round_id=rid)>1 then raise exception 'Generator speed cap failed'; end if;
   update public.training_doorprize_responses set started_at=clock_timestamp()-interval '10 seconds' where round_id=rid;
   for idx in 2..(ceil((g.config->>'target_turns')::numeric/3)::int+1) loop perform public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',jsonb_build_object('kind','crank','seq',idx,'turns',3)));end loop;
  else
   move:=jsonb_build_object('kind','solve','move_id','wrong-check-'||g.game_key,'value','null'::jsonb,'stage',0);
   if g.game_key in('circuit','load_priority') then move:=jsonb_set(move,'{value}','[]');end if;
   d:=public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',move));
   if (select penalty_ms from public.training_doorprize_responses where round_id=rid)<>2000 then raise exception 'Penalty failed'; end if;
   -- Retried network request must not add another penalty.
   d:=public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',move));
   if (select penalty_ms from public.training_doorprize_responses where round_id=rid)<>2000 then raise exception 'Retry double penalty'; end if;
   if exists(select 1 from public.training_doorprize_responses where round_id=rid and submitted_at is not null) then raise exception 'Wrong solution completed game'; end if;
   value:=case g.game_key when 'circuit' then g.solution->'stages'->0->'switches' when 'power_path' then g.solution->'path' when 'load_priority' then '["plc","scada","lamp"]'::jsonb else g.solution end;
   if g.game_key='load_priority' then
    perform public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',jsonb_build_object('kind','solve','move_id','overload-check','value','["plc","scada","pump"]'::jsonb)));
    if exists(select 1 from public.training_attendance where participant_id=p and day_no=2 and checked_out_at is not null) then raise exception 'Overload fabricated attendance'; end if;
   end if;
   if g.game_key='circuit' then
    for stage_idx in 0..3 loop
     d:=public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',jsonb_build_object('kind','solve','move_id','stage-check-'||stage_idx,'stage',stage_idx,'value',g.solution->'stages'->stage_idx->'switches')));
     if (select (game_progress->>'stage')::int from public.training_doorprize_responses where round_id=rid)<>stage_idx+1 then raise exception 'Circuit stage did not advance';end if;
     if stage_idx<3 and exists(select 1 from public.training_doorprize_responses where round_id=rid and submitted_at is not null) then raise exception 'Circuit completed early';end if;
    end loop;
   else
   d:=public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',jsonb_build_object('kind','solve','move_id','correct-check-'||g.game_key,'value',value)));
   end if;
  end if;
  if not exists(select 1 from public.training_doorprize_responses where round_id=rid and correct and submitted_at is not null and elapsed_ms>=penalty_ms) then raise exception 'Game % did not complete',g.game_key; end if;
  select submitted_at into first_time from public.training_doorprize_responses where round_id=rid;
  perform public.training_portal('door_move','e2e-games-qa',jsonb_build_object('token',token,'round_id',rid,'move',jsonb_build_object('kind','solve','move_id','late-change','value','null'::jsonb)));
  if (select submitted_at from public.training_doorprize_responses where round_id=rid)<>first_time then raise exception 'Completion mutated'; end if;
  perform public.training_portal('door_close','e2e-games-qa',jsonb_build_object('round_id',rid));
  if (select winner_participant_id from public.training_doorprize_rounds where id=rid)<>p then raise exception 'Winner not set'; end if;
 end loop;
 if not exists(select 1 from public.training_attendance where participant_id=p and day_no=2 and checked_out_at is not null) then raise exception 'Final game did not check out'; end if;
 if (select count(*) from public.training_doorprize_responses where participant_id=p and correct)<>6 then raise exception 'Expected six finished games'; end if;
 if has_table_privilege('anon','public.training_game_templates','select') or has_function_privilege('authenticated','public.training_game_evaluate(jsonb,jsonb,jsonb,jsonb,numeric)','execute') then raise exception 'Game engine public'; end if;
end $qa$;
select 'PASS six games: hidden puzzles, server validation, speed cap, penalty retry idempotency, overload, immutable completion, winners, final attendance and service-only engine' as verification;
rollback;
