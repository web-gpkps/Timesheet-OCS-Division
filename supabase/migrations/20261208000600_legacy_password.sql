-- Kata sandi lama dipakai terus, dan hanya admin yang mengganti kata sandi.
--
-- Hash scrypt dari tab Akun lama tidak bisa dipindah ke Supabase Auth, tetapi bisa diperiksa. Hash itu disimpan di
-- sini (tertutup, hanya fungsi di bawah untuk kunci server): saat seseorang masuk dengan kata sandi lamanya,
-- aplikasi memeriksanya terhadap hash ini, memasang kata sandi yang sama ke Supabase Auth, lalu menghapus hash-nya.
-- Tidak ada lagi kewajiban ganti kata sandi saat masuk pertama kali.

alter table public.profiles add column legacy_hash text;
alter table public.profiles alter column wajib_ganti set default false;
update public.profiles set wajib_ganti = false;

create function public.ts_legacy_hash(p_nama text) returns text
language sql stable set search_path = '' as $$
  select legacy_hash from public.profiles where lower(nama) = lower(p_nama);
$$;

create function public.ts_legacy_set(p_nama text, p_hash text) returns void
language sql set search_path = '' as $$
  update public.profiles set legacy_hash = p_hash where lower(nama) = lower(p_nama);
$$;

create function public.ts_legacy_clear(p_id uuid) returns void
language sql set search_path = '' as $$
  update public.profiles set legacy_hash = null where id = p_id;
$$;

revoke all on function public.ts_legacy_hash(text), public.ts_legacy_set(text, text), public.ts_legacy_clear(uuid)
  from public, anon, authenticated;
grant execute on function public.ts_legacy_hash(text), public.ts_legacy_set(text, text), public.ts_legacy_clear(uuid)
  to service_role;
