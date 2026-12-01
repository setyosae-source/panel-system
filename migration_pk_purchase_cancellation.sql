-- Preserve original orders, amounts paid, and the line numbers of past receipts.
ALTER TABLE public.pk_purchase_events
  ADD COLUMN order_revision integer,
  DROP CONSTRAINT pk_purchase_events_kind_check,
  ADD CONSTRAINT pk_purchase_events_kind_check
    CHECK (kind IN ('payment','shipment','receipt','handover','cancellation','refund'));

CREATE OR REPLACE FUNCTION private.pk_purchase_event_validate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare o public.pk_purchase_orders%rowtype; used numeric; lim numeric; line jsonb; line_qty numeric; line_total numeric; cancelled_qty numeric; cancelled_total numeric; net_paid numeric; existing public.pk_purchase_events%rowtype;
begin
 select * into o from public.pk_purchase_orders where id=new.order_id;
 if not found then raise exception 'Pemesanan tidak ditemukan'; end if;
 -- The earlier revision guard holds the PK lock used by orders and receipts.
 if new.kind in ('cancellation','refund') then
   select * into existing from public.pk_purchase_events where id=new.id;
   if found then
     if existing.order_id=new.order_id and existing.kind=new.kind
        and existing.line_no is not distinct from new.line_no and existing.qty is not distinct from new.qty
        and (new.kind='cancellation' or existing.amount is not distinct from new.amount)
        and existing.created_by=new.created_by and existing.event_date=new.event_date
        and existing.reference is not distinct from new.reference and existing.note is not distinct from new.note
        and existing.party is not distinct from new.party
        and existing.order_revision is not distinct from new.order_revision then
       return null;
     end if;
     raise exception 'Referensi transaksi sudah digunakan';
   end if;
 end if;
 if (new.kind='cancellation' or new.order_revision is not null)
    and new.order_revision is distinct from o.revision then
   raise exception 'Versi pemesanan berubah. Buka kembali detail pemesanan.';
 end if;
 if new.event_date<o.order_date then raise exception 'Tanggal transaksi sebelum pemesanan'; end if;
 if new.kind in ('payment','refund','shipment') then
   select coalesce(sum(amount) filter (where kind='cancellation'),0),
          coalesce(sum(amount) filter (where kind='payment'),0)-coalesce(sum(amount) filter (where kind='refund'),0)
   into cancelled_total,net_paid
   from public.pk_purchase_events where order_id=o.id;
 end if;
 if new.kind='payment' then
   if new.amount is null or new.amount<=0 or new.amount>1e15 or new.amount<>round(new.amount,2) or new.qty is not null or new.line_no is not null then raise exception 'Nominal pembayaran tidak valid'; end if;
   if net_paid+new.amount>o.total-cancelled_total then raise exception 'Pembayaran melebihi nilai pemesanan aktif'; end if;
 elsif new.kind='refund' then
   if new.amount is null or new.amount<=0 or new.amount>1e15 or new.amount<>round(new.amount,2)
      or new.qty is not null or new.line_no is not null or nullif(btrim(new.reference),'') is null then
     raise exception 'Nominal dan referensi bukti refund wajib valid';
   end if;
   if new.amount>net_paid-(o.total-cancelled_total) then
     raise exception 'Refund melebihi kelebihan pembayaran';
   end if;
 elsif new.kind='cancellation' then
   if new.line_no is null or new.line_no<1 or new.line_no>jsonb_array_length(o.lines)
      or new.qty is null or new.qty<=0 or new.qty>1e12 or new.amount is not null
      or nullif(btrim(new.note),'') is null or nullif(btrim(new.reference),'') is null then
     raise exception 'Qty, alasan dan konfirmasi pemasok wajib valid';
   end if;
   line:=o.lines->(new.line_no-1);
   line_qty:=(line->>'qty')::numeric;
   select coalesce(sum(qty) filter (where kind='receipt'),0),
          coalesce(sum(qty) filter (where kind='cancellation'),0),
          coalesce(sum(amount) filter (where kind='cancellation'),0)
   into used,cancelled_qty,cancelled_total
   from public.pk_purchase_events where order_id=o.id and line_no=new.line_no;
   if new.qty+used+cancelled_qty>line_qty then
     raise exception 'Qty batal melebihi barang yang belum diterima';
   end if;
   line_total:=round(line_qty*(line->>'unit_price')::numeric
        +coalesce((line->>'shipping')::numeric,0)-coalesce((line->>'discount')::numeric,0),2);
   new.amount:=round(line_total*(cancelled_qty+new.qty)/line_qty,2)-cancelled_total;
 elsif new.kind in ('receipt','handover') then
   if new.line_no is null or new.line_no<1 or new.line_no>jsonb_array_length(o.lines) or new.qty is null or new.qty<=0 or new.qty>1e12 or new.amount is not null then raise exception 'Qty atau material tidak valid'; end if;
   if new.kind='receipt' then
     select (o.lines->(new.line_no-1)->>'qty')::numeric-coalesce(sum(qty),0) into lim
     from public.pk_purchase_events where order_id=o.id and kind='cancellation' and line_no=new.line_no;
   else select coalesce(sum(qty),0) into lim from public.pk_purchase_events where order_id=o.id and kind='receipt' and line_no=new.line_no and event_date<=new.event_date; end if;
   select coalesce(sum(qty),0) into used from public.pk_purchase_events where order_id=o.id and kind=new.kind and line_no=new.line_no;
   if used+new.qty>lim then raise exception 'Qty melebihi sisa yang bisa diproses'; end if;
 else
   if new.amount is not null or new.qty is not null or new.line_no is not null then raise exception 'Data pengiriman tidak valid'; end if;
   if not exists(
     select 1 from jsonb_array_elements(o.lines) with ordinality as line(l,line_no)
     where (l->>'qty')::numeric > (
       select coalesce(sum(e.qty),0) from public.pk_purchase_events e
       where e.order_id=o.id and e.line_no=line.line_no and e.kind in ('cancellation','receipt')
     )
   ) then raise exception 'Tidak ada sisa barang untuk dikirim'; end if;
 end if;
 return new;
end $function$;

-- Keep excess payment reserved until an actual refund is recorded. Apportion
-- the remaining commitment over the original sources with reconciled cents.
CREATE OR REPLACE FUNCTION public.pk_purchase_funds(p_pk_id text)
 RETURNS TABLE(source_id text, component_name text, part_number text, unit text, qty_pk numeric, unit_price numeric, budget numeric, legacy_reserved numeric, extra_reserved numeric, new_reserved numeric, available numeric, own_qty_remaining numeric, outside_allowed boolean, source_type text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with base as (
 select i.id::text sid,i.component_name,i.part_number,i.unit,i.qty_pk,i.unit_price,
 greatest(0,coalesce(nullif(i.subtotal,0),i.qty_pk*i.unit_price,0)) cap,
 r.status,r.ordered_at,r.paid_at,r.qty_ordered,r.stage_details,
 d.disposition,lower(trim(coalesce(i.unit,'')))='pax' is_pax
 from public.po_pk_items i
 left join public.po_pk_procurement r on r.pk_id=i.pk_id and r.pk_item_id=i.id::text
 left join public.pk_budget_sources d on d.pk_id=i.pk_id and d.source_id=i.id
 where i.pk_id=p_pk_id
), ext as (
 select a->>'source_id' sid,sum((a->>'amount')::numeric) amt
 from public.pk_budget_materials m cross join lateral jsonb_array_elements(m.allocations) a
 where m.pk_id=p_pk_id group by 1
), active_orders as (
 select o.* from public.pk_purchase_orders o
 where o.pk_id=p_pk_id and o.cancelled_at is null
 and o.id::text is distinct from nullif(current_setting('panel.purchase_edit_id',true),'')
), event_totals as (
 select e.order_id,
 coalesce(sum(e.amount) filter (where e.kind='cancellation'),0) cancelled,
 coalesce(sum(e.amount) filter (where e.kind='payment'),0)
 - coalesce(sum(e.amount) filter (where e.kind='refund'),0) net_paid
 from public.pk_purchase_events e join active_orders o on o.id=e.order_id
 where e.kind in ('cancellation','payment','refund') group by e.order_id
), allocation_totals as (
 select o.id,a->>'source_id' sid,sum((a->>'amount')::numeric) amt,
 case when coalesce(e.cancelled,0)>0 and o.total>0 then
 greatest(o.total-e.cancelled,e.net_paid)/o.total else 1 end ratio
 from active_orders o left join event_totals e on e.order_id=o.id
 cross join lateral jsonb_array_elements(o.lines) l
 cross join lateral jsonb_array_elements(l->'allocations') a
 group by o.id,a->>'source_id',o.total,e.cancelled,e.net_paid
), allocation_running as (
 select sid,amt,ratio,sum(amt) over(partition by id order by sid) cumulative
 from allocation_totals
), ord as (
 select sid,sum(round(cumulative*ratio,2)-round((cumulative-amt)*ratio,2)) amt
 from allocation_running group by sid
), own as (
 select l->>'original_id' sid,sum((l->>'qty')::numeric-coalesce(c.qty,0)) qty
 from active_orders o
 cross join lateral jsonb_array_elements(o.lines) with ordinality as line(l,line_no)
 left join lateral (
  select sum(e.qty) qty from public.pk_purchase_events e
  where e.order_id=o.id and e.kind='cancellation' and e.line_no=line.line_no
 ) c on true
 where nullif(l->>'original_id','') is not null group by 1
), calc as (
 select b.*,coalesce(ext.amt,0) ex,coalesce(ord.amt,0) nw,
 case when coalesce(b.status,'Belum Dibeli')<>'Belum Dibeli' or b.ordered_at is not null then
 case when b.paid_at is not null and b.stage_details->'2'->>'payment_amount' is not null and coalesce(b.qty_ordered,0)>=coalesce(b.qty_pk,0) then greatest(0,(b.stage_details->'2'->>'payment_amount')::numeric) else b.cap end
 else 0 end lg,
 case when b.disposition is not null or b.is_pax or coalesce(b.status,'Belum Dibeli')<>'Belum Dibeli' or b.ordered_at is not null then 0 else greatest(0,coalesce(b.qty_pk,0)-coalesce(own.qty,0)) end rem,
 coalesce(own.qty,0) own_qty
 from base b left join ext on ext.sid=b.sid left join ord on ord.sid=b.sid left join own on own.sid=b.sid
)
select sid,component_name,part_number,unit,qty_pk,unit_price,cap,lg,ex,nw,greatest(0,cap-lg-ex-nw),rem,
 (disposition is not null or (is_pax and lg=0) or (not is_pax and (own_qty>=coalesce(qty_pk,0) and own_qty>0 or paid_at is not null and stage_details->'2'->>'payment_amount' is not null and coalesce(qty_ordered,0)>=coalesce(qty_pk,0)))),
 case when disposition is not null then disposition when is_pax then 'PAX' when lg>0 or own_qty>0 then 'Sisa pembelian' else 'Material PK' end
from calc
$function$;
