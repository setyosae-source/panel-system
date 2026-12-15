-- Wording only; preserve solutions, running attempts, timestamps, scores and penalties.
update public.training_game_templates
set config=jsonb_set(config,'{stages,2}',(config->'stages'->2)||jsonb_build_object(
 'label','Persiapan Sebelum Bekerja',
 'scenario','Anda mendapat tugas merapikan material di area kerja. Pekerjaan belum dimulai.',
 'prompt','Urutkan tahapan persiapan kerja aman, dari memahami tugas sampai siap memulai pekerjaan.'))
where game_key='safety' and config->'stages'->2->>'id'='prepare';
update public.training_doorprize_rounds
set game_config=jsonb_set(game_config,'{stages,2}',(game_config->'stages'->2)||jsonb_build_object(
 'label','Persiapan Sebelum Bekerja',
 'scenario','Anda mendapat tugas merapikan material di area kerja. Pekerjaan belum dimulai.',
 'prompt','Urutkan tahapan persiapan kerja aman, dari memahami tugas sampai siap memulai pekerjaan.'))
where game_key='safety' and state in('draft','released') and game_config->'stages'->2->>'id'='prepare';
