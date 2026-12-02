-- 0113 — Tesserino PGS dell'atleta (testo libero), importabile dal file dell'anagrafica.
alter table athletes add column if not exists tesserino_pgs text;
comment on column athletes.tesserino_pgs is 'Numero del tesserino PGS.';
-- Rollback: alter table athletes drop column if exists tesserino_pgs;
