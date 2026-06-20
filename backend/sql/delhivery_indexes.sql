create index if not exists idx_delhivery_reference_no
  on public.delhivery (reference_no);

create index if not exists idx_delhivery_waybill
  on public.delhivery (waybill);
