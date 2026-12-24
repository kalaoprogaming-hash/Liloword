-- Liloword · sécurité (24 décembre 2026) : codes de sauvegarde gardés en HMAC avec le poivre du serveur,
-- journal des actions de l'administration, paiements Liloword+ (montant et référence notés par le serveur).

alter table liloword.accounts drop constraint if exists accounts_recovery_hash_check;
alter table liloword.accounts add constraint accounts_recovery_hash_check check (recovery_hash ~ '^(h1:)?[0-9a-f]{64}$');

create table if not exists liloword.admin_log (id bigint generated always as identity primary key, at timestamptz not null default now(),
  pid uuid references liloword.accounts (pid) on delete set null, action text not null check (char_length(action) <= 40), detail jsonb);
create index if not exists admin_log_at_idx on liloword.admin_log (at desc);
create index if not exists admin_log_pid_idx on liloword.admin_log (pid);

-- un paiement reste après la suppression du compte (comptabilité), mais sans le lien vers le joueur
create table if not exists liloword.payments (id bigint generated always as identity primary key, at timestamptz not null default now(),
  pid uuid references liloword.accounts (pid) on delete set null, days integer not null check (days between -3650 and 3650),
  amount integer check (amount between 0 and 10000000), currency text not null default 'XAF' check (char_length(currency) = 3),
  ref text check (char_length(ref) <= 80), by_pid uuid references liloword.accounts (pid) on delete set null);
create index if not exists payments_pid_idx on liloword.payments (pid);
create index if not exists payments_by_idx on liloword.payments (by_pid);

alter table liloword.admin_log enable row level security;
alter table liloword.payments enable row level security;
revoke all on liloword.admin_log, liloword.payments from public, anon, authenticated;
