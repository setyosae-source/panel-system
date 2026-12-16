do $$
declare cfg jsonb;sol jsonb;r jsonb;
begin
 select config,solution into cfg,sol from public.training_game_templates where game_key='safety';
 cfg:=jsonb_set(cfg,'{stages,2}','{"id": "prepare", "type": "select", "presentation": "review", "label": "Cek Kesiapan Kerja", "scenario": "Tim akan merapikan material di gudang. Pekerjaan belum dimulai. Periksa kondisi berikut.", "prompt": "Pilih hanya 2 kondisi yang belum aman dan perlu diperbaiki. Kondisi yang sudah aman tidak perlu dipilih.", "count": 2, "items": [{"id": "access_clear", "label": "Jalur berjalan dan pintu keluar sudah bebas dari barang."}, {"id": "damaged_cable", "label": "Kabel alat terkelupas tetap akan dipakai karena alat masih menyala."}, {"id": "ppe_checked", "label": "APD sudah diperiksa dan sesuai rambu serta bahaya pekerjaan."}, {"id": "wet_floor", "label": "Lantai tergenang air akan dibiarkan agar pekerjaan cepat selesai."}, {"id": "stop_report", "label": "Jika ada kondisi tidak aman, pekerjaan dihentikan dan dilaporkan."}]}'::jsonb);
 sol:=jsonb_set(sol,'{stages,2}','["damaged_cable","wet_floor"]'::jsonb);
 r:=public.training_game_evaluate(cfg,sol,'{"stage":2}','{"kind":"solve","stage":2,"move_id":"review-wrong-001","value":["access_clear","ppe_checked"]}',0);
 if not (r->>'wrong')::boolean or (r->'progress'->>'stage')::int<>2 then raise exception 'Safe conditions incorrectly accepted for repair'; end if;
 r:=public.training_game_evaluate(cfg,sol,'{"stage":2}','{"kind":"solve","stage":2,"move_id":"review-right-001","value":["wet_floor","damaged_cable"]}',0);
 if (r->>'wrong')::boolean or (r->'progress'->>'stage')::int<>3 then raise exception 'Correct unsafe conditions rejected'; end if;
 r:=public.training_game_evaluate(cfg,sol,'{"stage":2}','{"kind":"solve","stage":2,"move_id":"review-extra-001","value":["wet_floor","damaged_cable","stop_report"]}',0);
 if not (r->>'wrong')::boolean then raise exception 'Unnecessary repair selected'; end if;
end $$;
select 'PASS: only unsafe conditions need repair; no assumed sequence; either selection order accepted' result;
