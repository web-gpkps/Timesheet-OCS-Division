-- Penjadwal sinkronisasi (pg_cron + pg_net). Migrasi ini hanya MEMASANG fungsinya; jadwal baru berjalan setelah
-- `ts_sync_enable(url, secret)` dipanggil (saat cutover, setelah aplikasi ber-rute /api/sync di-deploy).
--
-- Hemat kuota: cron berdetak tiap 5 menit tetapi hanya memanggil aplikasi bila ADA pekerjaan (baris pending, atau
-- Apps Script menandai edit). Idle = tidak ada panggilan sama sekali ke Vercel maupun Google. Ditambah satu rekonsiliasi
-- penuh harian (jaring pengaman) yang sekaligus menjaga project Free tidak di-pause karena sepi.

create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;

-- Jenis pekerjaan berikutnya: 'push' (ada baris pending), 'full' (ada tanda edit Sheet), atau null.
drop function if exists public.ts_sync_due();
create function public.ts_sync_due() returns text
language sql stable set search_path = '' as $$
  select case
    when not coalesce((select (lease_until is null or lease_until < now()) and (failures = 0 or next_run_at <= now()) from public.sync_state where id), false) then null
    when exists (select 1 from public.sheet_row where pending) then 'push'
    when coalesce((select hint_at > coalesce(last_ok_at, 'epoch') from public.sync_state where id), false) then 'full'
    else null
  end;
$$;

create function public.ts_sync_cron(p_kind text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare v_kind text := coalesce(p_kind, public.ts_sync_due()); v_url text; v_secret text;
begin
  if v_kind is null then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'ts_sync_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'ts_sync_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_secret),
    body := jsonb_build_object('kind', v_kind),
    timeout_milliseconds := 55000);
end $$;

-- Aktifkan jadwal: simpan URL dan rahasia di Vault (tidak pernah di tabel biasa), jadwalkan dua pekerjaan.
create function public.ts_sync_enable(p_url text, p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_url !~ '^https://' or length(p_secret) < 24 then raise exception 'url https dan rahasia >= 24 karakter wajib'; end if;
  delete from vault.secrets where name in ('ts_sync_url', 'ts_sync_secret');
  perform vault.create_secret(p_url, 'ts_sync_url');
  perform vault.create_secret(p_secret, 'ts_sync_secret');
  perform cron.unschedule(jobname) from cron.job where jobname in ('ts-sync-tick', 'ts-sync-daily');
  perform cron.schedule('ts-sync-tick', '*/5 * * * *', 'select public.ts_sync_cron()');
  -- 20:00 UTC = 03:00 WIB
  perform cron.schedule('ts-sync-daily', '0 20 * * *', $job$select public.ts_sync_cron('full')$job$);
end $$;

create function public.ts_sync_disable() returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('ts-sync-tick', 'ts-sync-daily');
  delete from vault.secrets where name in ('ts_sync_url', 'ts_sync_secret');
end $$;

revoke all on function public.ts_sync_due(), public.ts_sync_cron(text), public.ts_sync_enable(text, text), public.ts_sync_disable()
  from public, anon, authenticated;
grant execute on function public.ts_sync_due(), public.ts_sync_cron(text), public.ts_sync_enable(text, text), public.ts_sync_disable()
  to service_role;
