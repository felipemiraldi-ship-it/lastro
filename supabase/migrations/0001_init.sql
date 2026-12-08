-- Lastro — schema inicial
-- Tudo pertence a uma "casa" (household). Quem é membro da casa lê e escreve tudo dela.

create extension if not exists pgcrypto;

-- ───────────── Casa e membros ─────────────
create table households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Minha casa',
  join_code text not null unique default upper(substr(encode(gen_random_bytes(6),'hex'),1,8)),
  created_at timestamptz not null default now()
);

create table members (
  household_id uuid not null references households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null default '',
  role text not null default 'member' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);
create index on members(user_id);

create or replace function is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from members where household_id = h and user_id = auth.uid())
$$;

-- Cria a casa do primeiro usuário
create or replace function create_household(p_name text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  insert into households(name) values (coalesce(nullif(p_name,''),'Minha casa')) returning id into h;
  insert into members(household_id,user_id,display_name,role) values (h, auth.uid(), coalesce(p_display,''), 'owner');
  return h;
end $$;

-- Entra numa casa existente com o código de convite
create or replace function join_household(p_code text, p_display text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select id into h from households where join_code = upper(trim(p_code));
  if h is null then raise exception 'código inválido'; end if;
  insert into members(household_id,user_id,display_name) values (h, auth.uid(), coalesce(p_display,''))
  on conflict do nothing;
  return h;
end $$;

-- ───────────── Finanças domésticas ─────────────
create table accounts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  kind text not null default 'corrente' check (kind in ('corrente','poupanca','carteira','investimento','beneficio','outro')),
  initial_balance numeric(14,2) not null default 0,
  initial_date date,
  color text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table cards (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  closing_day int not null default 1 check (closing_day between 1 and 31),
  due_day int not null default 10 check (due_day between 1 and 31),
  credit_limit numeric(14,2),
  pay_account_id uuid references accounts(id) on delete set null,
  holder text,
  color text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);

create table categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  parent_id uuid references categories(id) on delete cascade,
  name text not null,
  kind text not null check (kind in ('D','R','T')),
  color text,
  archived boolean not null default false,
  unique (household_id, parent_id, name)
);

create table transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  kind text not null check (kind in ('D','R','T')),
  date date not null,                 -- data do evento (compra)
  eff_date date not null,             -- data de efetivação (débito na conta / vencimento da fatura)
  amount numeric(14,2) not null,      -- negativo = saída, positivo = entrada
  description text not null default '',
  category_id uuid references categories(id) on delete set null,
  account_id uuid references accounts(id) on delete set null,
  card_id uuid references cards(id) on delete set null,
  status text not null default 'C' check (status in ('P','C')),
  series_id uuid,                     -- agrupa parcelas / recorrências / pares de transferência
  inst_n int, inst_of int,            -- parcela n de N
  recurring boolean not null default false,
  note text,
  bank_text text,                     -- descrição original do banco (para regras e conciliação)
  import_key text,                    -- evita duplicar em reimportações
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on transactions(household_id, eff_date);
create index on transactions(household_id, series_id);
create unique index transactions_import_key on transactions(household_id, import_key) where import_key is not null;

create table budgets (
  household_id uuid not null references households(id) on delete cascade,
  category_id uuid not null references categories(id) on delete cascade,
  amount numeric(14,2) not null,       -- valor mensal planejado (positivo)
  primary key (household_id, category_id)
);

create table goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  name text not null,
  target numeric(14,2) not null,
  deadline date,
  color text,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table goal_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  goal_id uuid not null references goals(id) on delete cascade,
  date date not null default current_date,
  amount numeric(14,2) not null,
  note text
);

create table rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  pattern text not null,               -- texto normalizado que a descrição contém
  rename_to text,
  category_id uuid references categories(id) on delete cascade,
  unique (household_id, pattern)
);

create table notes (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  month date,                          -- primeiro dia do mês, ou null
  body text not null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

-- ───────────── Investimentos ─────────────
create table assets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  ticker text not null,
  name text,
  class text not null check (class in ('acao','fii','etf','bdr','stock','reit','etf_ext','tesouro','cdb','lci_lca','debenture','fundo','previdencia','cripto','caixa','outro')),
  bucket text not null check (bucket in ('A','R','C','I')),   -- ARCA: Ações, Real estate, Caixa, Internacional
  currency text not null default 'BRL',
  broker text,
  owner text,
  target_weight numeric(6,2),          -- peso-alvo dentro da classe ARCA (opcional)
  quote_source text not null default 'brapi' check (quote_source in ('brapi','manual')),
  price numeric(18,6),                 -- cotação (ou valor total atual, para renda fixa manual)
  price_at timestamptz,
  index_rate text,                     -- ex.: '110% CDI', 'IPCA+6,2%'
  maturity date,
  archived boolean not null default false,
  unique (household_id, ticker, broker, owner)
);

create table inv_ops (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households(id) on delete cascade,
  asset_id uuid not null references assets(id) on delete cascade,
  date date not null,
  kind text not null check (kind in ('C','V','P','B','S','A')),
  -- C compra | V venda | P provento (dividendo/JCP/rendimento) | B bonificação (qtd sem custo)
  -- S desdobro/grupamento (qty = fator) | A atualização de valor (renda fixa: valor total atual)
  qty numeric(20,8) not null default 0,
  price numeric(18,6) not null default 0,
  fees numeric(14,2) not null default 0,
  amount numeric(14,2) not null default 0,   -- valor financeiro (compra/venda/provento)
  subkind text,                              -- 'Dividendo', 'JCP', 'Rendimento'…
  note text,
  import_key text,
  created_at timestamptz not null default now()
);
create index on inv_ops(household_id, asset_id, date);
create unique index inv_ops_import_key on inv_ops(household_id, import_key) where import_key is not null;

create table inv_settings (
  household_id uuid primary key references households(id) on delete cascade,
  targets jsonb not null default '{"A":25,"R":25,"C":25,"I":25}',
  benchmark text not null default 'CDI'
);

create table inv_snapshots (
  household_id uuid not null references households(id) on delete cascade,
  month date not null,
  market numeric(16,2) not null,
  invested numeric(16,2) not null,
  by_bucket jsonb,
  primary key (household_id, month)
);

-- ───────────── RLS ─────────────
do $$
declare t text;
begin
  foreach t in array array['accounts','cards','categories','transactions','budgets','goals','goal_entries','rules','notes','assets','inv_ops','inv_settings','inv_snapshots'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "%1$s_member" on %1$I for all using (is_member(household_id)) with check (is_member(household_id))', t);
  end loop;
end $$;

alter table households enable row level security;
create policy households_member on households for select using (is_member(id));
create policy households_update on households for update using (is_member(id));

alter table members enable row level security;
create policy members_read on members for select using (is_member(household_id));
create policy members_self on members for update using (user_id = auth.uid());

-- updated_at automático
create or replace function touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger transactions_touch before update on transactions for each row execute function touch();

-- Realtime: os dois membros veem as mudanças um do outro na hora
alter publication supabase_realtime add table accounts, cards, categories, transactions, budgets, goals, goal_entries, rules, notes, assets, inv_ops, inv_settings, inv_snapshots;
alter table budgets replica identity full;
alter table inv_settings replica identity full;
alter table inv_snapshots replica identity full;
