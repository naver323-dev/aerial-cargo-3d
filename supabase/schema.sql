-- 3D 공중 화물수송 및 적재 최적화 체계 — Supabase PostgreSQL 스키마
-- Supabase Dashboard > SQL Editor에 복사하여 실행하세요.

create table if not exists public.cargo_presets (
  id text primary key,
  name text not null check (char_length(name) between 1 and 80),
  code text not null check (char_length(code) between 1 and 24),
  category text not null check (category in ('standard', 'fragile', 'heavy', 'coldChain', 'hazmat')),
  length_cm numeric(8, 2) not null check (length_cm >= 10 and length_cm <= 3600),
  width_cm numeric(8, 2) not null check (width_cm >= 10 and width_cm <= 640),
  height_cm numeric(8, 2) not null check (height_cm >= 10 and height_cm <= 440),
  weight_kg numeric(10, 2) not null check (weight_kg >= 1 and weight_kg <= 150000),
  quantity integer not null default 1 check (quantity >= 1 and quantity <= 50),
  allow_rotation boolean not null default true,
  stackable boolean not null default true,
  floor_only boolean not null default false,
  priority text not null default 'normal' check (priority in ('urgent', 'normal')),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.dispatch_plans (
  id text primary key,
  title text not null check (char_length(title) between 1 and 120),
  dispatch_mode text not null check (dispatch_mode in ('auto_single', 'auto_fleet', 'manual')),
  primary_aircraft_id text not null check (primary_aircraft_id in ('CN235', 'C130J', 'B767F', 'C17', 'B747F', 'AN124')),
  sortie_count integer not null default 1 check (sortie_count >= 1 and sortie_count <= 20),
  total_items integer not null check (total_items >= 0 and total_items <= 200),
  placed_items integer not null check (placed_items >= 0 and placed_items <= 200),
  total_weight_kg numeric(12, 2) not null default 0,
  volume_utilization_pct numeric(5, 2) not null default 0,
  weight_utilization_pct numeric(5, 2) not null default 0,
  cg_longitudinal_pct numeric(5, 2) not null default 50,
  cg_lateral_offset_cm numeric(8, 2) not null default 0,
  cg_in_envelope boolean not null default true,
  manifest_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 인덱스
create index if not exists idx_cargo_presets_updated_at on public.cargo_presets (updated_at desc);
create index if not exists idx_dispatch_plans_updated_at on public.dispatch_plans (updated_at desc);

-- RLS 활성화 (데모/개인 워크스페이스용 공개 정책 — 실제 운영 시 auth.uid() 기반 정책으로 교체하세요)
alter table public.cargo_presets enable row level security;
alter table public.dispatch_plans enable row level security;

drop policy if exists "Allow anon read write cargo_presets" on public.cargo_presets;
create policy "Allow anon read write cargo_presets"
  on public.cargo_presets
  for all
  using (true)
  with check (true);

drop policy if exists "Allow anon read write dispatch_plans" on public.dispatch_plans;
create policy "Allow anon read write dispatch_plans"
  on public.dispatch_plans
  for all
  using (true)
  with check (true);
