-- ============================================================
-- 0111 — Orario delle notifiche dei certificati scelto dall'utente.
-- preferenze_notifiche accetta anche il tipo 'certificati' e ha una colonna orario_minuti
-- (minuti dalla mezzanotte, ora italiana; assente = 540, cioe' 09:00).
-- Per i certificati non c'e' una preferenza "attiva": si ricevono se il dispositivo e' iscritto alle push
-- (come prima). Scrittura solo tramite imposta_orario_certificati (security definer).
-- ============================================================

alter table preferenze_notifiche drop constraint if exists preferenze_notifiche_tipo_check;
alter table preferenze_notifiche
  add constraint preferenze_notifiche_tipo_check check (tipo in ('partita_live', 'convocazioni', 'certificati'));

alter table preferenze_notifiche add column if not exists orario_minuti smallint;
alter table preferenze_notifiche drop constraint if exists preferenze_notifiche_orario_check;
alter table preferenze_notifiche
  add constraint preferenze_notifiche_orario_check
  check (orario_minuti is null or (orario_minuti between 0 and 1439 and orario_minuti % 15 = 0));

create or replace function imposta_orario_certificati(p_minuti integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Devi essere autenticato.';
  end if;
  if p_minuti is null or p_minuti < 0 or p_minuti > 1439 or p_minuti % 15 <> 0 then
    raise exception 'Orario non valido: usa passi di 15 minuti.';
  end if;

  insert into preferenze_notifiche (user_id, tipo, attiva, orario_minuti, aggiornato_il)
  values (auth.uid(), 'certificati', true, p_minuti, now())
  on conflict (user_id, tipo) do update
    set orario_minuti = excluded.orario_minuti, aggiornato_il = now();
end;
$$;

revoke execute on function imposta_orario_certificati(integer) from public, anon;
grant execute on function imposta_orario_certificati(integer) to authenticated;

-- Rollback:
-- drop function if exists imposta_orario_certificati(integer);
-- delete from preferenze_notifiche where tipo = 'certificati';
-- alter table preferenze_notifiche drop column if exists orario_minuti;
-- alter table preferenze_notifiche drop constraint preferenze_notifiche_tipo_check,
--   add constraint preferenze_notifiche_tipo_check check (tipo in ('partita_live','convocazioni'));
