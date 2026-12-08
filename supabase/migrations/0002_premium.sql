-- Preferência de lembretes por e-mail (cron semanal)
alter table households add column if not exists notify_email boolean not null default true;
