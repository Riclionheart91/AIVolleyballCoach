-- 0112 — Un solo job ogni 15 minuti al posto dei due giri di notifica-certificati.
-- La funzione decide da sola (ora italiana, giorno, orario scelto da ciascun utente) a chi mandare; nel weekend non
-- invia nulla. Il vecchio giro del venerdi' e quello quotidiano sui scaduti sono sostituiti da questo.

do $$
begin
  if exists (select 1 from cron.job where jobname = 'notifica_certificati_venerdi') then
    perform cron.unschedule('notifica_certificati_venerdi');
  end if;
  if exists (select 1 from cron.job where jobname = 'notifica_certificati_scaduti_giornaliero') then
    perform cron.unschedule('notifica_certificati_scaduti_giornaliero');
  end if;
  if exists (select 1 from cron.job where jobname = 'notifica_certificati_quarto_ora') then
    perform cron.unschedule('notifica_certificati_quarto_ora');
  end if;

  perform cron.schedule(
    'notifica_certificati_quarto_ora',
    '*/15 * * * *',
    $cron$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'certificati_project_url') || '/functions/v1/notifica-certificati',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'certificati_publishable_key')
      ),
      body := '{}'::jsonb
    ) as request_id;
    $cron$
  );
end $$;

-- Rollback: cron.unschedule('notifica_certificati_quarto_ora') e ricreare i due job di 0064 e 0102.
