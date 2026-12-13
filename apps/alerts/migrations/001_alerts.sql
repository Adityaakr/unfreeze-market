-- Alert rules, fired events (the in-app inbox) and Telegram links. Own tables in the shared
-- recorder database; the recorder's tables are never written.
create table if not exists alert_rules (
  id text primary key,
  wallet text not null,
  loan text,
  metric text not null check (metric in ('health_shadow', 'health_conservative', 'p_liq')),
  threshold numeric not null,
  target numeric not null default 1.25,
  webhook_url text,
  telegram_code text unique,
  telegram_chat_id bigint,
  manage_token_hash text not null,
  active boolean not null default true,
  state text not null default 'armed' check (state in ('armed', 'fired')),
  last_value numeric,
  last_loan text,
  last_checked_at timestamptz,
  last_fired_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists alert_rules_wallet on alert_rules (wallet) where active;
create index if not exists alert_rules_chat on alert_rules (telegram_chat_id) where telegram_chat_id is not null;

create table if not exists alert_events (
  id bigserial primary key,
  rule_id text not null references alert_rules (id) on delete cascade,
  wallet text not null,
  loan text,
  kind text not null check (kind in ('fired', 'reminder', 'cleared', 'test')),
  metric text not null,
  value numeric,
  threshold numeric not null,
  title text not null,
  body text not null,
  links jsonb not null default '{}',
  deliveries jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists alert_events_wallet on alert_events (wallet, created_at desc);

create table if not exists alert_runs (
  id bigserial primary key,
  started_at timestamptz not null,
  finished_at timestamptz,
  rules int not null default 0,
  wallets int not null default 0,
  fired int not null default 0,
  errors jsonb not null default '[]'
);
