begin;
do $$
declare pid uuid;hash text;v jsonb;ans jsonb;before_original jsonb;after_original jsonb;
begin
 before_original:=public.training_final_ranking('skpi-i7267');
 insert into public.training_sessions(id,title,customer,project_no) values('qa-extra-rollback','QA','QA','QA');
 update public.training_sessions set phase='finished',attendance_closed_at=now() where id='qa-extra-rollback';
 update public.training_extra_tests set session_id='qa-extra-rollback' where id='closing-20261216';
 hash:=encode(extensions.digest(repeat('qa-extra-token',4),'sha256'),'hex');
 insert into public.training_participants(session_id,name,department,token_hash) values('qa-extra-rollback','QA rollback only','QA',hash) returning id into pid;
 v:=public.training_extra_service('state','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4)));
 if jsonb_array_length(v->'questions')<>0 or v->'attempt'<>'null'::jsonb then raise exception 'Draft leaked questions';end if;
 begin perform public.training_extra_service('start','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4)));raise exception 'Allowed start while draft';exception when others then if sqlerrm='Allowed start while draft' then raise;end if;end;
 perform public.training_extra_service('open','qa-extra-rollback');
 v:=public.training_extra_service('start','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4)));
 if jsonb_array_length(v->'questions')<>5 or (v->'questions'->0) ? 'correct_index' then raise exception 'Question data invalid/leaked';end if;
 select jsonb_object_agg(q.id::text,i) into ans from public.training_extra_questions q cross join generate_series(0,3) i where q.test_id='closing-20261216' and public.training_option_index(hash,100000+q.id,i)=q.correct_index;
 perform public.training_extra_service('save','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4),'answers',ans));
 v:=public.training_extra_service('trainer','qa-extra-rollback');
 if (v->'participants'->0->>'answered')::int<>5 or v->'participants'->0->'score'<>'null'::jsonb then raise exception 'Live progress invalid';end if;
 begin perform public.training_extra_service('save','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4),'answers','{"1":8}'::jsonb));raise exception 'Accepted invalid answer';exception when others then if sqlerrm='Accepted invalid answer' then raise;end if;end;
 perform public.training_extra_service('close','qa-extra-rollback');
 v:=public.training_extra_service('submit','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4),'answers',ans));
 if (v->'attempt'->>'score')::numeric<>100 or v->'attempt'->'submitted_at'='null'::jsonb then raise exception 'Final grading failed';end if;
 v:=public.training_extra_service('submit','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4),'answers','{}'::jsonb));
 if (v->'attempt'->>'score')::numeric<>100 then raise exception 'Repeated submit changed score';end if;
 -- Exercise expiration without changing any real participant attempt.
 update public.training_extra_attempts set submitted_at=null,score=null,started_at=now()-interval '6 minutes',deadline=now()-interval '1 minute',answers=ans-'5' where participant_id=pid;
 v:=public.training_extra_service('state','qa-extra-rollback',jsonb_build_object('token',repeat('qa-extra-token',4)));
 if (v->'attempt'->>'score')::numeric<>80 or not (v->'attempt'->>'auto_submitted')::boolean then raise exception 'Deadline finalization failed';end if;
 begin perform public.training_extra_service('state','qa-extra-rollback',jsonb_build_object('token',repeat('unknown-token',4)));raise exception 'Accepted foreign identity';exception when others then if sqlerrm='Accepted foreign identity' then raise;end if;end;
 after_original:=public.training_final_ranking('skpi-i7267');
 if before_original<>after_original then raise exception 'Original ranking changed';end if;
 if has_function_privilege('anon','public.training_extra_service(text,text,jsonb)','execute') or has_table_privilege('authenticated','public.training_extra_questions','select') then raise exception 'Public data exposure';end if;
end $$;
rollback;
select 'PASS: independent test start/save/submit/expiry, live monitor, shuffled grading, idempotency, authorization and original ranking preserved; QA rolled back' result;
