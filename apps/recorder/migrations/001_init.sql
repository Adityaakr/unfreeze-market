-- One row per recorder tick (one per minute in the freeze window).
create table if not exists ticks (
  id bigserial primary key,
  minute timestamptz not null unique,
  started_at timestamptz not null,
  finished_at timestamptz,
  mode text not null,
  cg_calls int not null default 0,
  rpc_calls int not null default 0,
  quotes int not null default 0,
  oracles int not null default 0,
  loans int not null default 0,
  errors jsonb not null default '[]'
);

-- Asset universe: RWA id, Solana wrapper mints and their pools (refreshed every 30 min).
create table if not exists assets (
  asset text primary key,
  rwa_id text not null,
  name text,
  kind text not null,
  treasury_entity text,
  treasury_coin text,
  solana_tokens jsonb not null default '[]',
  pools jsonb not null default '[]',
  updated_at timestamptz not null default now()
);

-- Every shadow-price input quote. price_usd is as quoted (per token for wrappers);
-- per-share = price_usd / multiplier when multiplier is set.
create table if not exists quotes (
  id bigserial primary key,
  tick_id bigint not null references ticks(id) on delete cascade,
  minute timestamptz not null,
  asset text not null,
  source text not null,
  venue text not null,
  instrument text not null,
  coin_id text,
  price_usd numeric,
  multiplier numeric,
  weight_basis text,
  weight_usd numeric,
  volume_24h_usd numeric,
  observed_at timestamptz,
  stale boolean not null default false,
  anomaly boolean not null default false,
  extra jsonb
);
create index if not exists quotes_asset_minute on quotes (asset, minute);
create index if not exists quotes_minute on quotes (minute);

-- Price each lending market is using, per stock reserve / vault.
create table if not exists oracle_prices (
  id bigserial primary key,
  tick_id bigint not null references ticks(id) on delete cascade,
  minute timestamptz not null,
  protocol text not null,
  market text not null,
  account text not null,
  asset text,
  mint text,
  symbol text,
  price numeric,
  oracle_updated_at timestamptz,
  slot bigint,
  extra jsonb
);
create index if not exists oracle_prices_asset_minute on oracle_prices (asset, minute);
create index if not exists oracle_prices_minute on oracle_prices (minute);

-- Token-2022 Scaled UI multiplier per wrapper mint.
create table if not exists mint_multipliers (
  minute timestamptz not null,
  mint text not null,
  asset text,
  multiplier numeric not null,
  new_multiplier numeric,
  new_multiplier_effective_at timestamptz,
  primary key (minute, mint)
);

-- Open loans in the stock markets (snapshot every LOANS_EVERY_MIN minutes).
create table if not exists loans (
  id bigserial primary key,
  tick_id bigint not null references ticks(id) on delete cascade,
  minute timestamptz not null,
  protocol text not null,
  market text not null,
  account text not null,
  owner text,
  collateral jsonb not null,
  debt jsonb not null,
  deposited_value_usd numeric,
  debt_value_usd numeric,
  bf_adjusted_debt_usd numeric,
  allowed_borrow_usd numeric,
  liquidation_borrow_usd numeric,
  last_update_slot bigint,
  extra jsonb
);
create index if not exists loans_minute on loans (minute);
create index if not exists loans_account_minute on loans (account, minute);

-- Shadow price per asset per minute. method says which implementation produced it.
create table if not exists shadow_prices (
  minute timestamptz not null,
  asset text not null,
  method text not null,
  price numeric,
  band_low numeric,
  band_high numeric,
  grade text,
  sources int not null,
  oracle_price numeric,
  oracle_protocol text,
  gap_pct numeric,
  detail jsonb,
  primary key (minute, asset, method)
);

-- WebSocket trades aggregated per pool per minute.
create table if not exists ws_trades_minute (
  minute timestamptz not null,
  pool text not null,
  asset text,
  trades int not null,
  volume_usd numeric not null,
  vwap_usd numeric,
  last_price_usd numeric,
  last_trade_at timestamptz,
  primary key (minute, pool)
);

-- CoinGecko credit usage, sampled hourly from /key.
create table if not exists api_usage (
  at timestamptz primary key,
  monthly_credit bigint,
  used bigint,
  remaining bigint
);
