begin;
create table public.pk_realization_line_mappings (
 pk_id text not null references public.po_pk(id) on delete cascade,
 order_id uuid not null references public.pk_purchase_orders(id) on delete cascade,
 line_no integer not null check(line_no between 1 and 100),
 mapping_kind text not null check(mapping_kind in ('item','outside','unmapped')),
 pk_item_id uuid references public.po_pk_items(id) on delete restrict,
 line_signature jsonb not null check(jsonb_typeof(line_signature)='array'),
 budget_override numeric(18,2) check(budget_override>=0),
 reason text not null check(length(trim(reason))>0),
 updated_by text not null,
 updated_at timestamptz not null default now(),
 primary key(order_id,line_no),
 check((mapping_kind='item' and pk_item_id is not null) or (mapping_kind<>'item' and pk_item_id is null)),
 check(mapping_kind='item' or budget_override is null)
);
create index pk_realization_mappings_pk_idx on public.pk_realization_line_mappings(pk_id);
alter table public.pk_realization_line_mappings enable row level security;
revoke all on public.pk_realization_line_mappings from public,anon,authenticated;
grant select,insert,update on public.pk_realization_line_mappings to anon,authenticated;
create policy pk_realization_mapping_read on public.pk_realization_line_mappings
 for select to anon,authenticated using ((select private.pk_purchase_documents_can_view()));
create policy pk_realization_mapping_insert on public.pk_realization_line_mappings
 for insert to anon,authenticated with check ((select private.pk_budget_can_manage()) and updated_by=(select private.panel_actor()->>'id'));
create policy pk_realization_mapping_update on public.pk_realization_line_mappings
 for update to anon,authenticated using ((select private.pk_budget_can_manage()))
 with check ((select private.pk_budget_can_manage()) and updated_by=(select private.panel_actor()->>'id'));

create function private.pk_realization_mapping_validate()
returns trigger language plpgsql set search_path='' as $$
declare o public.pk_purchase_orders; l jsonb; signature jsonb; cap numeric;
begin
 select * into o from public.pk_purchase_orders where id=new.order_id;
 if not found or o.pk_id<>new.pk_id then raise exception 'Order bukan bagian PK ini';end if;
 if new.line_no>jsonb_array_length(o.lines) then raise exception 'Baris barang tidak ditemukan';end if;
 l:=o.lines->(new.line_no-1);
 signature:=jsonb_build_array(coalesce(l->>'name',''),coalesce((l->>'qty')::numeric,0),coalesce(l->>'unit',''),coalesce((l->>'unit_price')::numeric,0),coalesce((l->>'shipping')::numeric,0),coalesce((l->>'discount')::numeric,0),nullif(l->>'original_id',''));
 if new.line_signature is distinct from signature then raise exception 'Barang berubah; muat ulang laporan sebelum menyimpan pemetaan';end if;
 if new.pk_item_id is not null then
  select greatest(0,coalesce(nullif(subtotal,0),qty_pk*unit_price,0)) into cap from public.po_pk_items where id=new.pk_item_id and pk_id=new.pk_id;
  if not found then raise exception 'Item pengajuan bukan bagian PK ini';end if;
  if new.budget_override>cap then raise exception 'Pembagian anggaran melebihi nilai item PK';end if;
 end if;
 new.updated_at:=now();return new;
end $$;
revoke all on function private.pk_realization_mapping_validate() from public;
create trigger pk_realization_mapping_validate before insert or update on public.pk_realization_line_mappings
 for each row execute function private.pk_realization_mapping_validate();

-- This replacement was explicitly confirmed by Setyo in this conversation.
-- Keep report classification separate from the source-of-funds allocations.
insert into public.pk_realization_line_mappings(pk_id,order_id,line_no,mapping_kind,pk_item_id,line_signature,reason,updated_by)
select o.pk_id,o.id,x.n::integer,'item','3ce3c09c-6052-4752-9f30-faca08ec7ed0'::uuid,
 jsonb_build_array(coalesce(x.l->>'name',''),coalesce((x.l->>'qty')::numeric,0),coalesce(x.l->>'unit',''),coalesce((x.l->>'unit_price')::numeric,0),coalesce((x.l->>'shipping')::numeric,0),coalesce((x.l->>'discount')::numeric,0),nullif(x.l->>'original_id','')),
 'Setyo mengonfirmasi seluruh fuse dan fuse holder pada dua invoice ini menggantikan item Fuse Holder + Fuse 2A; biaya terkait mengikuti invoice.','usr-admin-001'
from public.pk_purchase_orders o cross join lateral jsonb_array_elements(o.lines) with ordinality x(l,n)
where o.pk_id='PK-PP8RM-X3' and o.id in ('24a8e068-70d4-5d0c-87cf-9e8596859f20','46d1c9fa-4e91-5156-bf3d-a99386207eab');
commit;
