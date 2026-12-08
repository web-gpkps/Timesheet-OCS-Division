-- Akun aplikasi di atas Supabase Auth.
--
-- Kata sandi dan sesi dikelola Supabase Auth. Tabel `profiles` hanya memuat identitas aplikasi (nama pegawai,
-- peran, aktif, penghitung gagal login). Seperti tabel lain: tertutup untuk anon/authenticated, hanya fungsi
-- di bawah yang bisa dijalankan kunci server. Pendaftaran mandiri dimatikan di config (enable_signup=false).

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nama text not null unique check (length(nama) between 1 and 80),
  peran text not null check (peran in ('Division Head', 'Admin Analyst', 'Analyst')),
  aktif boolean not null default true,
  -- Kata sandi sementara yang dibuat admin: pemilik wajib menggantinya saat masuk pertama kali.
  wajib_ganti boolean not null default true,
  gagal integer not null default 0 check (gagal >= 0),
  terkunci_hingga timestamptz,
  login_terakhir timestamptz,
  dibuat timestamptz not null default now()
);
create unique index profiles_nama_lower on public.profiles (lower(nama));

alter table public.profiles enable row level security;
revoke all on public.profiles from public, anon, authenticated;
grant select, insert, update, delete on public.profiles to service_role;
create policy "hanya server" on public.profiles as restrictive for all to anon, authenticated using (false) with check (false);

-- Daftar akun untuk data master (tanpa rahasia).
create function public.ts_accounts() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'nama', nama, 'peran', peran, 'aktif', aktif, 'wajib_ganti', wajib_ganti) order by nama), '[]'::jsonb)
  from public.profiles;
$$;

-- Tahap 1 login: nama -> email Auth + status kunci. Tidak membocorkan apa pun bila nama tidak ada (null).
create function public.ts_login_begin(p_nama text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  select p.id, p.aktif, p.terkunci_hingga, u.email into r
  from public.profiles p join auth.users u on u.id = p.id
  where lower(p.nama) = lower(p_nama);
  if not found then return null; end if;
  return jsonb_build_object('id', r.id, 'email', r.email, 'aktif', r.aktif,
    'terkunci_hingga', r.terkunci_hingga);
end $$;

-- Tahap 2a: kata sandi salah. Mengunci akun setelah p_max kali berturut-turut.
create function public.ts_login_fail(p_nama text, p_max integer default 5, p_lock_minutes integer default 15) returns jsonb
language plpgsql set search_path = '' as $$
declare r public.profiles;
begin
  update public.profiles set
    gagal = case when gagal + 1 >= p_max then 0 else gagal + 1 end,
    terkunci_hingga = case when gagal + 1 >= p_max then now() + make_interval(mins => p_lock_minutes) else terkunci_hingga end
  where lower(nama) = lower(p_nama)
  returning * into r;
  if not found then return null; end if;
  return jsonb_build_object('terkunci_hingga', r.terkunci_hingga, 'gagal', r.gagal);
end $$;

-- Tahap 2b: berhasil.
create function public.ts_login_ok(p_id uuid) returns void
language sql set search_path = '' as $$
  update public.profiles set gagal = 0, terkunci_hingga = null, login_terakhir = now() where id = p_id;
$$;

-- Buat atau ubah profil (id dari Supabase Auth, dibuat oleh server lewat Admin API).
create function public.ts_profile_save(p_id uuid, p_nama text, p_peran text, p_aktif boolean, p_wajib boolean) returns void
language sql set search_path = '' as $$
  insert into public.profiles (id, nama, peran, aktif, wajib_ganti) values (p_id, p_nama, p_peran, p_aktif, p_wajib)
  on conflict (id) do update set peran = excluded.peran, aktif = excluded.aktif, wajib_ganti = excluded.wajib_ganti;
$$;

-- Peran/aktif saja (kata sandi tidak berubah).
create function public.ts_profile_role(p_nama text, p_peran text, p_aktif boolean) returns void
language sql set search_path = '' as $$
  update public.profiles set peran = p_peran, aktif = p_aktif where lower(nama) = lower(p_nama);
$$;

create function public.ts_profile_must_change(p_nama text, p_wajib boolean) returns void
language sql set search_path = '' as $$
  update public.profiles set wajib_ganti = p_wajib, gagal = 0, terkunci_hingga = null where lower(nama) = lower(p_nama);
$$;

-- id Auth dari nama (untuk ganti/reset kata sandi lewat Admin API).
create function public.ts_profile_id(p_nama text) returns uuid
language sql stable set search_path = '' as $$
  select id from public.profiles where lower(nama) = lower(p_nama);
$$;

revoke all on function public.ts_accounts(), public.ts_login_begin(text), public.ts_login_fail(text, integer, integer),
  public.ts_login_ok(uuid), public.ts_profile_save(uuid, text, text, boolean, boolean),
  public.ts_profile_role(text, text, boolean), public.ts_profile_must_change(text, boolean),
  public.ts_profile_id(text) from public, anon, authenticated;
grant execute on function public.ts_accounts(), public.ts_login_begin(text), public.ts_login_fail(text, integer, integer),
  public.ts_login_ok(uuid), public.ts_profile_save(uuid, text, text, boolean, boolean),
  public.ts_profile_role(text, text, boolean), public.ts_profile_must_change(text, boolean),
  public.ts_profile_id(text) to service_role;
