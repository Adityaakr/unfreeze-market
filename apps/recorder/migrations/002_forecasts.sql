-- The called shot: forecasts frozen at a cut-off before an oracle reopen (docs/called-shot.md).
-- body is the canonical JSON exactly as hashed; sha256 is its hex digest.
create table if not exists forecasts (
  id bigserial primary key,
  cutoff timestamptz not null unique,
  t1 timestamptz not null,
  t2 timestamptz not null,
  reveal_at timestamptz not null,
  sha256 text not null,
  body text not null,
  created_at timestamptz not null default now()
);
