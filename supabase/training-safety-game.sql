CREATE OR REPLACE FUNCTION public.training_game_evaluate(p_config jsonb, p_solution jsonb, p_progress jsonb, p_move jsonb, p_elapsed_ms numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
 if kind='safety' then
  stage_no:=coalesce((progress->>'stage')::int,0);
  if stage_no>=jsonb_array_length(p_config->'stages') then return jsonb_build_object('progress',progress,'complete',true,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<stage_no then return jsonb_build_object('progress',progress,'complete',false,'wrong',false); end if;
  if coalesce((p_move->>'stage')::int,-1)<>stage_no then raise exception 'Selesaikan tahap Safety yang aktif terlebih dahulu'; end if;
  expected:=p_solution->'stages'->stage_no;
  if p_config->'stages'->stage_no->>'type' in('find','select') then
   if jsonb_typeof(value) is distinct from 'array' then raise exception 'Pilih item pada ilustrasi'; end if;
   ok:=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(value) x)=(select coalesce(jsonb_agg(x order by x),'[]') from jsonb_array_elements(expected) x);
  else ok:=value=expected; end if;
  progress:=jsonb_build_object('stage',stage_no+case when coalesce(ok,false) then 1 else 0 end,'last_move_id',p_move->>'move_id','checks',coalesce((progress->>'checks')::int,0)+1,'feedback',case when coalesce(ok,false) then '✓ Tahap selesai' else 'Belum tepat · +2 detik' end);
  return jsonb_build_object('progress',progress,'complete',coalesce(ok,false) and stage_no+1=jsonb_array_length(p_config->'stages'),'wrong',not coalesce(ok,false));
 end if;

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
end $function$

;
insert into public.training_game_templates(game_key,title,slot,question,config,solution) values ('safety','Safety & APD — Siap Bekerja Aman','opening','Amankan area, pilih APD, dan tentukan tindakan kerja yang aman.','{"kind": "safety", "version": 1, "stages": [{"id": "hazards", "type": "find", "label": "Temukan Bahaya", "prompt": "Ketuk 4 kondisi tidak aman di area kerja.", "count": 4, "items": [{"id": "wet", "label": "Lantai basah"}, {"id": "cable", "label": "Kabel melintang"}, {"id": "exit", "label": "Jalur keluar terhalang"}, {"id": "lead", "label": "Kabel alat rusak"}]}, {"id": "ppe", "type": "select", "label": "Pilih APD", "prompt": "Untuk merapikan material, rambu area mewajibkan helm, sepatu keselamatan, kacamata dan sarung tangan kerja. Pilih yang layak.", "count": 4, "items": [{"id": "goggles", "label": "Kacamata utuh", "icon": "goggles"}, {"id": "broken_glove", "label": "Sarung tangan sobek", "icon": "glove", "damaged": true}, {"id": "boots", "label": "Sepatu keselamatan utuh", "icon": "boots"}, {"id": "helmet", "label": "Helm utuh", "icon": "helmet"}, {"id": "sandals", "label": "Sandal", "icon": "sandals"}, {"id": "gloves", "label": "Sarung tangan kerja utuh", "icon": "glove"}, {"id": "broken_helmet", "label": "Helm retak", "icon": "helmet", "damaged": true}]}, {"id": "prepare", "type": "order", "label": "Persiapan Kerja", "prompt": "Ketuk langkah persiapan secara berurutan.", "items": [{"id": "controls", "label": "Tentukan pengendalian"}, {"id": "ready", "label": "Briefing; mulai setelah dinyatakan aman"}, {"id": "scope", "label": "Pahami pekerjaan"}, {"id": "equipment", "label": "Periksa izin yang diperlukan, alat & APD"}, {"id": "risk", "label": "Identifikasi bahaya"}]}, {"id": "energy", "type": "choice", "label": "Amankah Disentuh?", "prompt": "MCB input OFF, tetapi baterai dan suplai alternatif belum diperiksa. Teknisi akan membuka bagian dalam panel. Apa tindakan Anda?", "items": [{"id": "touch", "label": "Mulai; MCB input sudah OFF"}, {"id": "stop", "label": "Hentikan. Petugas berwenang mengidentifikasi seluruh energi, melakukan isolasi/LOTO, mengamankan energi tersimpan dan memverifikasi aman sesuai SOP."}, {"id": "gloves_only", "label": "Cukup memakai sarung tangan kerja"}]}, {"id": "emergency", "type": "choice", "label": "Tanggap Darurat", "prompt": "Alarm evakuasi berbunyi. Apa tindakan Anda?", "items": [{"id": "tools", "label": "Kembali mengambil alat dan barang pribadi"}, {"id": "gather", "label": "Berkumpul di dekat sumber bahaya"}, {"id": "evacuate", "label": "Hentikan pekerjaan dengan aman, ikuti arahan petugas dan jalur evakuasi menuju titik kumpul."}]}]}'::jsonb,'{"stages": [["wet", "cable", "exit", "lead"], ["helmet", "boots", "goggles", "gloves"], ["scope", "risk", "controls", "equipment", "ready"], "stop", "evacuate"]}'::jsonb) on conflict(game_key) do update set title=excluded.title,question=excluded.question,config=excluded.config,solution=excluded.solution;
create index if not exists training_doorprize_responses_scoreboard_idx on public.training_doorprize_responses(participant_id,submitted_at) where submitted_at is not null;
