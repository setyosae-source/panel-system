begin;

create function private.pk_purchase_documents_can_view()
returns boolean language sql stable set search_path = '' as $$
 select coalesce(private.pk_budget_can_manage() or
   a->'permissions'->>'pk_procurement_view' in ('true','1'),false)
 from (select private.panel_actor() a) s
$$;
revoke all on function private.pk_purchase_documents_can_view() from public;
grant execute on function private.pk_purchase_documents_can_view() to anon,authenticated;

create table public.pk_purchase_documents (
 id uuid primary key,
 order_id uuid not null references public.pk_purchase_orders(id),
 document_type text not null check(document_type in ('invoice','receipt','payment','delivery','other')),
 file_name text not null check(length(file_name) between 1 and 255),
 file_path text not null unique,
 file_size bigint not null check(file_size between 1 and 10485760),
 mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
 created_by text not null,
 created_at timestamptz not null default now(),
 check(file_path = order_id::text || '/' || id::text || case mime_type
   when 'application/pdf' then '.pdf' when 'image/jpeg' then '.jpg'
   when 'image/png' then '.png' when 'image/webp' then '.webp' end)
);
create index pk_purchase_documents_order_idx on public.pk_purchase_documents(order_id,created_at);
alter table public.pk_purchase_documents enable row level security;
revoke all on public.pk_purchase_documents from public,anon,authenticated;
grant select,insert on public.pk_purchase_documents to anon,authenticated;
create policy pk_purchase_documents_read on public.pk_purchase_documents
 for select to anon,authenticated using ((select private.pk_purchase_documents_can_view()));
create policy pk_purchase_documents_insert on public.pk_purchase_documents
 for insert to anon,authenticated with check (
  (select private.pk_budget_can_manage()) and created_by=(select private.panel_actor()->>'id')
  and exists(select 1 from public.pk_purchase_orders o where o.id=order_id)
 );

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('pk-purchase-docs','pk-purchase-docs',false,10485760,
 array['application/pdf','image/jpeg','image/png','image/webp']);

create function private.pk_purchase_document_path_access(p_path text,p_write boolean)
returns boolean language sql stable set search_path = '' as $$
 select (case when p_write then private.pk_budget_can_manage()
  else private.pk_purchase_documents_can_view() end)
  and p_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|jpg|png|webp)$'
  and exists(select 1 from public.pk_purchase_orders o where o.id::text=split_part(p_path,'/',1))
$$;
revoke all on function private.pk_purchase_document_path_access(text,boolean) from public;
grant execute on function private.pk_purchase_document_path_access(text,boolean) to anon,authenticated;

-- Restrictive policies protect only this new bucket despite older permissive
-- project policies. Existing buckets and their behaviour are unchanged.
create policy pk_purchase_docs_storage_read on storage.objects as restrictive
 for select to anon,authenticated using (
 bucket_id<>'pk-purchase-docs' or private.pk_purchase_document_path_access(name,false));
create policy pk_purchase_docs_storage_insert on storage.objects as restrictive
 for insert to anon,authenticated with check (
 bucket_id<>'pk-purchase-docs' or private.pk_purchase_document_path_access(name,true));
create policy pk_purchase_docs_storage_update on storage.objects as restrictive
 for update to anon,authenticated using (bucket_id<>'pk-purchase-docs')
 with check(bucket_id<>'pk-purchase-docs');
create policy pk_purchase_docs_storage_cleanup on storage.objects as restrictive
 for delete to anon,authenticated using (bucket_id<>'pk-purchase-docs' or (
 private.pk_purchase_document_path_access(name,true)
 and not exists(select 1 from public.pk_purchase_documents d where d.file_path=name)));

commit;
