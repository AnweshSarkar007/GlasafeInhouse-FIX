-- Keep the live creator Approach channel constraint aligned with the app.
-- Instagram is a supported contact method in the Approach form and API.
-- Safe to reapply; existing rows already satisfy the prior constraint.
begin;

alter table public.influencers
  drop constraint if exists influencers_approached_via_check;

alter table public.influencers
  add constraint influencers_approached_via_check
  check (
    approached_via is null
    or approached_via in ('Whatsapp', 'Call', 'Email', 'Instagram')
  );

commit;
