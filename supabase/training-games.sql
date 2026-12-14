-- Install core training schema, then training-attendance.sql, then this file.
-- Existing attendance deployments: apply this file first, then the updated attendance functions.
begin;
create table if not exists public.training_game_templates (
 game_key text primary key,title text not null,slot text not null check(slot in('opening','closing')),
 question text not null,config jsonb not null,solution jsonb not null
);
alter table public.training_game_templates enable row level security;
revoke all on public.training_game_templates from anon,authenticated;
grant all on public.training_game_templates to service_role;
alter table public.training_doorprize_rounds add column if not exists game_key text references public.training_game_templates(game_key);
alter table public.training_doorprize_rounds add column if not exists game_config jsonb;
alter table public.training_doorprize_rounds add column if not exists game_solution jsonb;
alter table public.training_doorprize_responses add column if not exists game_progress jsonb not null default '{}';
alter table public.training_doorprize_responses add column if not exists penalty_ms int not null default 0;
insert into public.training_game_templates(game_key,title,slot,question,config,solution) values
('generator','Nyalakan 5 Rumah','opening','Putar roda generator searah jarum jam hingga lima rumah menyala. Enam putaran menyalakan satu rumah. Ini simulasi energi untuk permainan.',
 '{"kind":"generator","houses":5,"turns_per_house":6,"target_turns":30,"minimum_turn_ms":180}', '{}'),
('circuit','Misi UPS: 4 Target Berurutan','opening','Selesaikan empat target berurutan: rectifier, inverter, baterai, lalu bypass. Telusuri kabel bersilang dan periksa tiap target. Jalur yang benar tetap terkunci ON. Ini simulasi fungsi UPS, bukan urutan switching unit nyata.',
 '{"kind":"circuit","version":2,"width":440,"height":650,"stages":[{"id":"rectifier","label":"RECTIFIER","lesson":"Rectifier mengubah AC menjadi DC untuk bus DC dan pengisian baterai."},{"id":"inverter","label":"INVERTER","lesson":"Inverter mengubah DC menjadi AC untuk menyuplai beban."},{"id":"battery","label":"BATERAI","lesson":"Baterai menyimpan energi dan mendukung bus DC saat sumber utama terganggu."},{"id":"bypass","label":"BYPASS","lesson":"Static bypass adalah jalur AC alternatif; pada operasi normal tersedia sebagai cadangan."}],"nodes":[{"id":"source","label":"SUMBER GAME","x":220,"y":40,"type":"source"},{"id":"S1","label":"S1","x":55,"y":160,"type":"switch"},{"id":"S2","label":"S2","x":165,"y":160,"type":"switch"},{"id":"S3","label":"S3","x":275,"y":160,"type":"switch"},{"id":"S4","label":"S4","x":385,"y":160,"type":"switch"},{"id":"S5","label":"S5","x":55,"y":300,"type":"switch"},{"id":"S6","label":"S6","x":165,"y":300,"type":"switch"},{"id":"S7","label":"S7","x":275,"y":300,"type":"switch"},{"id":"S8","label":"S8","x":385,"y":300,"type":"switch"},{"id":"S9","label":"S9","x":55,"y":440,"type":"switch"},{"id":"S10","label":"S10","x":165,"y":440,"type":"switch"},{"id":"S11","label":"S11","x":275,"y":440,"type":"switch"},{"id":"S12","label":"S12","x":385,"y":440,"type":"switch"},{"id":"rectifier","label":"RECTIFIER","x":55,"y":580,"type":"load"},{"id":"inverter","label":"INVERTER","x":165,"y":580,"type":"load"},{"id":"battery","label":"BATERAI","x":275,"y":580,"type":"load"},{"id":"bypass","label":"BYPASS","x":385,"y":580,"type":"load"}],"edges":[["source","S1"],["source","S2"],["source","S3"],["source","S4"],["S1","S6"],["S2","S8"],["S3","S5"],["S4","S7"],["S5","S12"],["S6","S10"],["S7","S9"],["S8","S11"],["S9","rectifier"],["S10","inverter"],["S11","battery"],["S12","bypass"]]}',
 '{"stages":[{"id":"rectifier","switches":["S4","S7","S9"]},{"id":"inverter","switches":["S4","S7","S9","S1","S6","S10"]},{"id":"battery","switches":["S4","S7","S9","S1","S6","S10","S2","S8","S11"]},{"id":"bypass","switches":["S4","S7","S9","S1","S6","S10","S2","S8","S11","S3","S5","S12"]}]}'),
('components','Pasangkan Komponen & Fungsi','opening','Pasangkan empat komponen dengan fungsi yang sesuai. Pilih kartu komponen lalu fungsi pasangannya, atau geser kartunya.',
 '{"kind":"components","components":[{"id":"rectifier","label":"Rectifier"},{"id":"battery","label":"Baterai"},{"id":"inverter","label":"Inverter"},{"id":"bypass","label":"Static bypass"}],"functions":[{"id":"f3","label":"Mengubah DC menjadi AC"},{"id":"f4","label":"Jalur alternatif AC ke beban ketika sistem mengizinkan"},{"id":"f1","label":"Mengubah AC menjadi DC"},{"id":"f2","label":"Menyimpan energi untuk pasokan cadangan"}]}',
 '{"rectifier":"f1","battery":"f2","inverter":"f3","bypass":"f4"}'),
('power_path','PLN Padam, Lewat Mana Dayanya?','closing','Sumber AC utama UPS online double-conversion padam. Baterai dan inverter normal, bypass tidak tersedia. Susun tiga komponen jalur pasokan dari sumber cadangan sampai beban.',
 '{"kind":"power_path","length":3,"nodes":[{"id":"rectifier","label":"Rectifier"},{"id":"load","label":"Beban AC"},{"id":"battery","label":"Baterai DC"},{"id":"bypass","label":"Bypass"},{"id":"inverter","label":"Inverter"},{"id":"source","label":"Sumber AC utama"}]}',
 '{"path":["battery","inverter","load"]}'),
('alarm','Detektif Alarm','closing','Baca HMI simulasi. Tentukan kondisi UPS dan tindakan awal yang sesuai. Ikuti SOP lokasi untuk tindakan pada unit nyata.',
 '{"kind":"alarm","hmi":{"input_ac":"GAGAL","mode":"BATTERY","battery_percent":18,"load_percent":45},"diagnoses":[{"id":"overload","label":"UPS mengalami overload"},{"id":"battery","label":"Beban disuplai baterai melalui inverter"},{"id":"normal","label":"Sumber utama normal"},{"id":"bypass","label":"Beban disuplai bypass"}],"actions":[{"id":"reset","label":"Reset semua alarm tanpa pemeriksaan"},{"id":"battery_off","label":"Putuskan baterai segera"},{"id":"monitor_prepare","label":"Pantau sisa runtime, laporkan gangguan dan siapkan shutdown terkendali sesuai SOP bila sumber belum pulih"},{"id":"add_load","label":"Tambahkan beban agar baterai cepat habis"}]}',
 '{"diagnosis":"battery","action":"monitor_prepare"}'),
('load_priority','Jaga Beban Tetap Menyala','closing','Sumber utama padam. Dalam simulasi ini kapasitas aktif UPS adalah 1.000 W. Pilih beban agar SEMUA beban kritis tetap tersuplai tanpa melebihi kapasitas. Nilai daya adalah contoh permainan.',
 '{"kind":"load_priority","capacity_w":1000,"loads":[{"id":"plc","label":"PLC & kontrol proses","watts":400,"critical":true},{"id":"scada","label":"SCADA & komunikasi","watts":300,"critical":true},{"id":"pump","label":"Pompa tambahan","watts":600,"critical":false},{"id":"lamp","label":"Lampu pendukung","watts":150,"critical":false},{"id":"ac","label":"AC ruangan","watts":800,"critical":false}]}', '{}')
on conflict(game_key) do update set title=excluded.title,slot=excluded.slot,question=excluded.question,config=excluded.config,solution=excluded.solution;

update public.training_doorprize_rounds r set question=t.question,game_config=t.config,game_solution=t.solution from public.training_game_templates t where r.game_key=t.game_key and t.game_key in ('circuit','generator') and r.state='draft';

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
commit;
