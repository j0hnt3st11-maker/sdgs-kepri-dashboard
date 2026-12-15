-- ============================================================================
-- SUPABASE SCHEMA: DASHBOARD SDGs PROVINSI KEPULAUAN RIAU (RAD 2026-2030)
-- Lingkup: Provinsi Kepulauan Riau (Data Kab/Kota di-freeze pada fase ini)
-- ============================================================================

-- 1. Tabel Profil OPD & Akun PIC
create table if not exists public.opd_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  short_name text unique not null,
  full_name text not null,
  role text not null default 'opd' check (role in ('opd', 'bappeda_admin')),
  pic_name text,
  pic_email text,
  created_at timestamptz not null default now()
);

-- 2. Tabel 17 Tujuan SDGs
create table if not exists public.sdg_goals (
  id integer primary key check (id between 1 and 17),
  title text not null,
  pokja text not null,
  color text not null
);

-- 3. Tabel Indikator SDGs (Matriks 1 & Bab II)
create table if not exists public.indicators (
  id text primary key,
  goal_id integer not null references public.sdg_goals(id) on delete cascade,
  code text not null,
  name text not null,
  opd_raw text,
  opd_short text not null,
  opd_id uuid references public.opd_profiles(id) on delete set null,
  y2022 text default '-',
  y2023 text default '-',
  y2024 text default '-',
  y2025_baseline text default '-',
  t2026 text default '-',
  t2027 text default '-',
  t2028 text default '-',
  t2029 text default '-',
  t2030 text default '-',
  real2026 text default '',
  is_provisional boolean not null default false, -- Penanda Data Sementara (pakai tahun sebelumnya)
  provisional_note text default '',
  verification_status text not null default 'Terverifikasi' check (verification_status in ('Terverifikasi', 'Menunggu Verifikasi', 'Perlu Revisi')),
  verified_by text,
  verified_at timestamptz,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

-- 4. Tabel Program, Kegiatan & Sub-Kegiatan Pemerintah (Matriks 2b)
create table if not exists public.programs_matrik2b (
  id text primary key,
  goal_id integer not null references public.sdg_goals(id) on delete cascade,
  indicator_code text,
  program_code text,
  program_name text,
  kegiatan_code text,
  kegiatan_name text,
  subkegiatan_code text,
  subkegiatan_name text not null,
  indikator_sub text,
  satuan text,
  target_2026 text,
  target_2027 text,
  target_2028 text,
  target_2029 text,
  target_2030 text,
  pagu_2026 text,
  pagu_2027 text,
  pagu_2028 text,
  pagu_2029 text,
  pagu_2030 text,
  sumber_dana text default 'APBD',
  lokasi text default 'Prov. Kepri',
  opd_short text,
  verification_status text not null default 'Terverifikasi' check (verification_status in ('Terverifikasi', 'Menunggu Verifikasi', 'Perlu Revisi')),
  updated_at timestamptz not null default now()
);

-- 5. Tabel Audit Log Verifikasi & Perubahan Data
create table if not exists public.verification_logs (
  id bigint generated always as identity primary key,
  entity_type text not null check (entity_type in ('indicator', 'program')),
  entity_id text not null,
  action text not null,
  actor_opd text,
  note text,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.opd_profiles enable row level security;
alter table public.sdg_goals enable row level security;
alter table public.indicators enable row level security;
alter table public.programs_matrik2b enable row level security;
alter table public.verification_logs enable row level security;

-- Kebijakan Baca Publik (Transparansi Dashboard)
create policy "Public read sdg_goals" on public.sdg_goals for select using (true);
create policy "Public read opd_profiles" on public.opd_profiles for select using (true);
create policy "Public read indicators" on public.indicators for select using (true);
create policy "Public read programs" on public.programs_matrik2b for select using (true);
create policy "Public read logs" on public.verification_logs for select using (true);

-- Kebijakan Tulis untuk PIC OPD (hanya indikator milik OPD-nya) & Admin Bappeda (semua)
create policy "OPD or Bappeda update indicators" on public.indicators
  for update to authenticated
  using (
    exists (
      select 1 from public.opd_profiles p
      where p.user_id = auth.uid()
        and (p.role = 'bappeda_admin' or p.short_name = indicators.opd_short)
    )
  )
  with check (
    exists (
      select 1 from public.opd_profiles p
      where p.user_id = auth.uid()
        and (p.role = 'bappeda_admin' or p.short_name = indicators.opd_short)
    )
  );

create policy "OPD or Bappeda insert/update programs" on public.programs_matrik2b
  for all to authenticated
  using (
    exists (
      select 1 from public.opd_profiles p
      where p.user_id = auth.uid()
        and (p.role = 'bappeda_admin' or p.short_name = programs_matrik2b.opd_short)
    )
  );

create policy "Authenticated insert logs" on public.verification_logs
  for insert to authenticated with check (true);
