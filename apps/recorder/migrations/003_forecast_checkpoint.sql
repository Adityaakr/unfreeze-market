-- Two calls a weekend (docs/called-shot.md): T1 = the Sunday call (every oracle), T2 = the Monday
-- call (Kamino, locked 09:00 ET). Existing rows are Sunday calls; their bytes and hashes are untouched.
alter table forecasts add column if not exists checkpoint text not null default 'T1'
  check (checkpoint in ('T1', 'T2'));
