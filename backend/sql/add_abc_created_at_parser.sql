create or replace function public.parse_abc_created_at(p_raw text)
returns timestamptz
language plpgsql
stable
as $$
declare
  v_raw text := btrim(coalesce(p_raw, ''));
  v_match text[];
  v_year int;
  v_month int;
  v_day int;
  v_hour int;
  v_minute int;
  v_second int;
  v_meridian text;
begin
  if v_raw = '' then
    return null;
  end if;

  if v_raw ~* '([zZ]|[+-]\d{2}:?\d{2})$' then
    begin
      return v_raw::timestamptz;
    exception when others then
      null;
    end;
  end if;

  v_match := regexp_match(
    v_raw,
    '^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$',
    'i'
  );
  if v_match is not null then
    v_year := v_match[1]::int;
    v_month := v_match[2]::int;
    v_day := v_match[3]::int;
    v_hour := coalesce(v_match[4], '0')::int;
    v_minute := coalesce(v_match[5], '0')::int;
    v_second := coalesce(v_match[6], '0')::int;
    v_meridian := upper(coalesce(v_match[7], ''));

    if v_meridian = 'PM' and v_hour < 12 then
      v_hour := v_hour + 12;
    elsif v_meridian = 'AM' and v_hour = 12 then
      v_hour := 0;
    end if;

    return timezone('Asia/Kolkata', make_timestamp(v_year, v_month, v_day, v_hour, v_minute, v_second));
  end if;

  v_match := regexp_match(
    v_raw,
    '^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?$',
    'i'
  );
  if v_match is not null then
    v_day := v_match[1]::int;
    v_month := v_match[2]::int;
    v_year := v_match[3]::int;

    if v_day <= 12 and v_month > 12 then
      v_day := v_match[2]::int;
      v_month := v_match[1]::int;
    end if;

    v_hour := coalesce(v_match[4], '0')::int;
    v_minute := coalesce(v_match[5], '0')::int;
    v_second := coalesce(v_match[6], '0')::int;
    v_meridian := upper(coalesce(v_match[7], ''));

    if v_meridian = 'PM' and v_hour < 12 then
      v_hour := v_hour + 12;
    elsif v_meridian = 'AM' and v_hour = 12 then
      v_hour := 0;
    end if;

    return timezone('Asia/Kolkata', make_timestamp(v_year, v_month, v_day, v_hour, v_minute, v_second));
  end if;

  return null;
end;
$$;

update public.abc_leads
set
  lead_created_at = public.parse_abc_created_at(lead_created_at_raw),
  updated_at = now()
where nullif(btrim(coalesce(lead_created_at_raw, '')), '') is not null
  and lead_created_at is distinct from public.parse_abc_created_at(lead_created_at_raw);

notify pgrst, 'reload schema';
