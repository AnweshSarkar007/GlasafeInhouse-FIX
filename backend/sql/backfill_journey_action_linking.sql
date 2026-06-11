-- Backfill journey rows with the best matching workspace action.
--
-- Rules:
--   * same order_id_clean
--   * same local work date
--   * prefer queue_type = event_type when possible
--   * otherwise latest order_logs.created_at on that order/date
--   * never overwrite an existing non-null value

with matched_actions as (
  select
    jl.id,
    best.action_id,
    best.created_at as action_created_at,
    best.agent_user_id,
    best.agent_name,
    best.agent_role
  from public.order_journey_logs jl
  left join lateral (
    select
      ol.action_id,
      ol.created_at,
      ol.agent_user_id,
      ol.agent_name,
      ol.agent_role
    from public.order_logs ol
    where ol.order_id_clean = jl.order_id_clean
      and (ol.created_at + interval '5 hours 30 minutes')::date = jl.event_date
    order by
      case
        when nullif(upper(trim(ol.queue_type)), '') = nullif(
          upper(trim(
            case
              when jl.event_type in ('RTO_MANUAL_DISPATCH', 'RTO_NEW_ORDER_CREATED') then 'RTO'
              else jl.event_type
            end
          )),
          ''
        ) then 0
        when ol.queue_type is null or trim(ol.queue_type) = '' then 1
        else 2
      end,
      ol.created_at desc,
      ol.id desc
    limit 1
  ) best on true
  where best.action_id is not null
)
update public.order_journey_logs jl
set source_action_id = coalesce(jl.source_action_id, m.action_id),
    transition_at    = coalesce(jl.transition_at, m.action_created_at)
from matched_actions m
where jl.id = m.id
  and (jl.source_action_id is null or jl.transition_at is null);

do $$
begin
  if exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'order_journey_logs'
      and column_name = 'attributed_agent_user_id'
  ) then
    execute $sql$
      with matched_actions as (
        select
          jl.id,
          best.agent_user_id,
          best.agent_name,
          best.agent_role
        from public.order_journey_logs jl
        left join lateral (
          select
            ol.agent_user_id,
            ol.agent_name,
            ol.agent_role
          from public.order_logs ol
          where ol.order_id_clean = jl.order_id_clean
            and (ol.created_at + interval '5 hours 30 minutes')::date = jl.event_date
          order by
            case
              when nullif(upper(trim(ol.queue_type)), '') = nullif(
                upper(trim(
                  case
                    when jl.event_type in ('RTO_MANUAL_DISPATCH', 'RTO_NEW_ORDER_CREATED') then 'RTO'
                    else jl.event_type
                  end
                )),
                ''
              ) then 0
              when ol.queue_type is null or trim(ol.queue_type) = '' then 1
              else 2
            end,
            ol.created_at desc,
            ol.id desc
          limit 1
        ) best on true
        where best.agent_user_id is not null
           or nullif(trim(best.agent_name), '') is not null
           or nullif(trim(best.agent_role), '') is not null
      )
      update public.order_journey_logs jl
      set attributed_agent_user_id = coalesce(jl.attributed_agent_user_id, m.agent_user_id),
          attributed_agent_name    = coalesce(jl.attributed_agent_name, m.agent_name),
          attributed_agent_role    = coalesce(jl.attributed_agent_role, m.agent_role)
      from matched_actions m
      where jl.id = m.id
        and (
          jl.attributed_agent_user_id is null
          or jl.attributed_agent_name is null
          or jl.attributed_agent_role is null
        );
    $sql$;
  end if;
end $$;

notify pgrst, 'reload schema';
