revoke all on function public.update_master_orders(text[]) from public, anon, authenticated;
grant execute on function public.update_master_orders(text[]) to service_role;

revoke all on function public.update_order_journey_logs(text[]) from public, anon, authenticated;
grant execute on function public.update_order_journey_logs(text[]) to service_role;
