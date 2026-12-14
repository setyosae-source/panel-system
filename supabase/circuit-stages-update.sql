create or replace function public.training_game_evaluate(p_config jsonb,p_solution jsonb,p_progress jsonb,p_move jsonb,p_elapsed_ms numeric)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare kind text:=p_config->>'kind';value jsonb:=p_move->'value';progress jsonb:=coalesce(p_progress,'{}');ok boolean:=false;turns int;allowance int;seq int;total int;item jsonb;v_count int;stage_no int;expected jsonb;
begin
 if jsonb_typeof(p_move) is distinct from 'object' then raise exception 'Gerakan game tidak valid'; end if;
 if kind='generator' then
  if p_move->>'kind' is distinct from 'crank' then raise exception 'Putar roda generator'; end if;
  seq:=(p_move->>'seq')::int;turns:=(p_move->>'turns')::int;
  if seq is null or seq<1 or turns is null or turns not between 1 and 3 then raise exception 'Gerakan putaran tidak valid'; end if;
  if seq<=coalesce((progress->>'seq')::int,0) then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if seq<>coalesce((progress->>'seq')::int,0)+1 then raise exception 'Sinkronkan putaran sebelum melanjutkan'; end if;
  total:=coalesce((progress->>'turns')::int,0);
  allowance:=greatest(0,floor(p_elapsed_ms/(p_config->>'minimum_turn_ms')::int)::int-total);
  total:=least((p_config->>'target_turns')::int,total+least(turns,allowance));
  progress:=jsonb_build_object('seq',seq,'turns',total,'houses',floor(total/(p_config->>'turns_per_house')::numeric));
  ok:=total>=(p_config->>'target_turns')::int;
  return jsonb_build_object('progress',progress,'complete',ok,'wrong',false);
 end if;
 if p_move->>'kind' is distinct from 'solve' then raise exception 'Periksa susunan game terlebih dahulu'; end if;
 if length(coalesce(p_move->>'move_id','')) not between 8 and 100 then raise exception 'Identitas gerakan tidak valid'; end if;
 if progress->>'last_move_id'=p_move->>'move_id' then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
 if kind='circuit' then
  if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih switch pada diagram'; end if;
  if p_config->>'version'='2' then
   stage_no:=coalesce((progress->>'stage')::int,0);
   if stage_no>=jsonb_array_length(p_config->'stages') then return jsonb_build_object('progress',progress,'complete',true,'wrong',false); end if;
   -- Stage claims are never trusted; stale requests return current progress without advancing.
   if coalesce((p_move->>'stage')::int,-1)<stage_no then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
   expected:=p_solution->'stages'->stage_no->'switches';
   ok:=p_move->>'stage'=stage_no::text and
     (select jsonb_agg(x order by x) from jsonb_array_elements(value) x) is not distinct from
     (select jsonb_agg(x order by x) from jsonb_array_elements(expected) x);
   progress:=progress||jsonb_build_object('last_move_id',p_move->>'move_id','stage',stage_no+case when coalesce(ok,false) then 1 else 0 end,
     'value',value,'locked_switches',case when coalesce(ok,false) then value else coalesce(progress->'locked_switches','[]'::jsonb) end,
     'checks',coalesce((progress->>'checks')::int,0)+1,
     'feedback',case when coalesce(ok,false) then (p_config->'stages'->stage_no->>'label')||' terhubung. '||case when stage_no=3 then 'Empat target selesai. UPS beroperasi normal.' else 'Lanjutkan target berikutnya.' end else 'Jalur atau urutan target belum tepat. Periksa kembali; penalti 2 detik.' end);
   return jsonb_build_object('progress',progress,'complete',coalesce(ok,false) and stage_no+1=jsonb_array_length(p_config->'stages'),'wrong',not coalesce(ok,false));
  end if;
  ok:=(select jsonb_agg(x order by x) from jsonb_array_elements(value) x) is not distinct from (select jsonb_agg(x order by x) from jsonb_array_elements(p_solution->'switches') x);
 elsif kind='components' then ok:=value=p_solution;
 elsif kind='power_path' then ok:=value=p_solution->'path';
 elsif kind='alarm' then ok:=value=p_solution;
 elsif kind='load_priority' then
  if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih beban'; end if;
  total:=0;v_count:=0;ok:=true;
  for item in select * from jsonb_array_elements(p_config->'loads') loop
   if value ? (item->>'id') then total:=total+(item->>'watts')::int;v_count:=v_count+1;
   elsif (item->>'critical')::boolean then ok:=false; end if;
  end loop;
  ok:=ok and total<=(p_config->>'capacity_w')::int and v_count=jsonb_array_length(value);
 else raise exception 'Jenis game tidak tersedia'; end if;
 progress:=jsonb_build_object('last_move_id',p_move->>'move_id','value',value,'checks',coalesce((progress->>'checks')::int,0)+1,'feedback',case when coalesce(ok,false) then 'Tantangan selesai' else 'Susunan belum tepat. Periksa kembali; penalti 2 detik.' end);
 return jsonb_build_object('progress',progress,'complete',coalesce(ok,false),'wrong',not coalesce(ok,false));
end $$;
revoke all on function public.training_game_evaluate(jsonb,jsonb,jsonb,jsonb,numeric) from public,anon,authenticated;
grant execute on function public.training_game_evaluate(jsonb,jsonb,jsonb,jsonb,numeric) to service_role;
update public.training_game_templates set title='Misi UPS: 4 Target Berurutan',question='Selesaikan empat target berurutan: rectifier, inverter, baterai, lalu bypass. Telusuri kabel bersilang dan periksa tiap target. Jalur yang benar tetap terkunci ON. Ini simulasi fungsi UPS, bukan urutan switching unit nyata.',config='{"kind":"circuit","version":2,"width":440,"height":650,"stages":[{"id":"rectifier","label":"RECTIFIER","lesson":"Rectifier mengubah AC menjadi DC untuk bus DC dan pengisian baterai."},{"id":"inverter","label":"INVERTER","lesson":"Inverter mengubah DC menjadi AC untuk menyuplai beban."},{"id":"battery","label":"BATERAI","lesson":"Baterai menyimpan energi dan mendukung bus DC saat sumber utama terganggu."},{"id":"bypass","label":"BYPASS","lesson":"Static bypass adalah jalur AC alternatif; pada operasi normal tersedia sebagai cadangan."}],"nodes":[{"id":"source","label":"SUMBER GAME","x":220,"y":40,"type":"source"},{"id":"S1","label":"S1","x":55,"y":160,"type":"switch"},{"id":"S2","label":"S2","x":165,"y":160,"type":"switch"},{"id":"S3","label":"S3","x":275,"y":160,"type":"switch"},{"id":"S4","label":"S4","x":385,"y":160,"type":"switch"},{"id":"S5","label":"S5","x":55,"y":300,"type":"switch"},{"id":"S6","label":"S6","x":165,"y":300,"type":"switch"},{"id":"S7","label":"S7","x":275,"y":300,"type":"switch"},{"id":"S8","label":"S8","x":385,"y":300,"type":"switch"},{"id":"S9","label":"S9","x":55,"y":440,"type":"switch"},{"id":"S10","label":"S10","x":165,"y":440,"type":"switch"},{"id":"S11","label":"S11","x":275,"y":440,"type":"switch"},{"id":"S12","label":"S12","x":385,"y":440,"type":"switch"},{"id":"rectifier","label":"RECTIFIER","x":55,"y":580,"type":"load"},{"id":"inverter","label":"INVERTER","x":165,"y":580,"type":"load"},{"id":"battery","label":"BATERAI","x":275,"y":580,"type":"load"},{"id":"bypass","label":"BYPASS","x":385,"y":580,"type":"load"}],"edges":[["source","S1"],["source","S2"],["source","S3"],["source","S4"],["S1","S6"],["S2","S8"],["S3","S5"],["S4","S7"],["S5","S12"],["S6","S10"],["S7","S9"],["S8","S11"],["S9","rectifier"],["S10","inverter"],["S11","battery"],["S12","bypass"]]}'::jsonb,solution='{"stages":[{"id":"rectifier","switches":["S4","S7","S9"]},{"id":"inverter","switches":["S4","S7","S9","S1","S6","S10"]},{"id":"battery","switches":["S4","S7","S9","S1","S6","S10","S2","S8","S11"]},{"id":"bypass","switches":["S4","S7","S9","S1","S6","S10","S2","S8","S11","S3","S5","S12"]}]}'::jsonb where game_key='circuit';
update public.training_doorprize_rounds r set question=t.question,game_config=t.config,game_solution=t.solution from public.training_game_templates t where r.game_key=t.game_key and t.game_key='circuit' and r.state='draft';
