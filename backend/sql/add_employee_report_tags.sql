alter table public.employee_users
  add column if not exists cod_report_tags text[] default null,
  add column if not exists abc_report_tags text[] default null;

update public.employee_users
set
  cod_report_tags = public.normalize_report_tags(cod_report_tags),
  abc_report_tags = public.normalize_report_tags(abc_report_tags);

update public.employee_users
set abc_report_tags = public.normalize_report_tags(array['ABC_SwetaT'])
where lower(trim(employee_name)) = lower(trim('Sweta Thapa'));

update public.employee_users
set abc_report_tags = public.normalize_report_tags(array['ABC_ArpanG'])
where lower(trim(employee_name)) = lower(trim('Arpan Ghosh'));

update public.employee_users
set abc_report_tags = public.normalize_report_tags(array['ABC_JayS'])
where lower(trim(employee_name)) = lower(trim('Jasdeep Singh'));

update public.employee_users
set cod_report_tags = public.normalize_report_tags(array['COD_SaptarshiD'])
where lower(trim(employee_name)) = lower(trim('Saptarshi Dutta'));

update public.employee_users
set cod_report_tags = public.normalize_report_tags(array['COD_ArjoD'])
where lower(trim(employee_name)) in (lower(trim('Arjo Das')), lower(trim('Arjo Dey')));

update public.employee_users
set cod_report_tags = public.normalize_report_tags(array['COD_RajG'])
where lower(trim(employee_name)) = lower(trim('Raj Ghosh'));

update public.employee_users
set cod_report_tags = public.normalize_report_tags(array['COD_SagnikD'])
where lower(trim(employee_name)) = lower(trim('Sagnik Das'));

update public.employee_users
set cod_report_tags = public.normalize_report_tags(array['COD_NishantS'])
where lower(trim(employee_name)) = lower(trim('Nishant S'));

alter table public.employee_users
  drop constraint if exists employee_users_cod_report_tags_limit;

alter table public.employee_users
  add constraint employee_users_cod_report_tags_limit
  check (cod_report_tags is null or cardinality(cod_report_tags) <= 5);

alter table public.employee_users
  drop constraint if exists employee_users_abc_report_tags_limit;

alter table public.employee_users
  add constraint employee_users_abc_report_tags_limit
  check (abc_report_tags is null or cardinality(abc_report_tags) <= 5);

create or replace function public.guard_employee_report_tags()
returns trigger
language plpgsql
as $$
declare
  conflict_name text;
  excluded_id uuid;
begin
  new.cod_report_tags := public.normalize_report_tags(new.cod_report_tags);
  new.abc_report_tags := public.normalize_report_tags(new.abc_report_tags);
  excluded_id := case when tg_op = 'UPDATE' then old.id else null end;

  if new.cod_report_tags is not null then
    select eu.employee_name
    into conflict_name
    from public.employee_users eu
    where (excluded_id is null or eu.id <> excluded_id)
      and eu.cod_report_tags && new.cod_report_tags
    limit 1;

    if conflict_name is not null then
      raise exception 'COD report tag already assigned to %', conflict_name;
    end if;
  end if;

  conflict_name := null;

  if new.abc_report_tags is not null then
    select eu.employee_name
    into conflict_name
    from public.employee_users eu
    where (excluded_id is null or eu.id <> excluded_id)
      and eu.abc_report_tags && new.abc_report_tags
    limit 1;

    if conflict_name is not null then
      raise exception 'ABC report tag already assigned to %', conflict_name;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists employee_users_report_tags_guard on public.employee_users;

create trigger employee_users_report_tags_guard
before insert or update on public.employee_users
for each row
execute function public.guard_employee_report_tags();
