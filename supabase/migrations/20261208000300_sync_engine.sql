-- Sinkronisasi Sheet <-> Supabase: keadaan, penanda perubahan, dan fungsi bantu (semua hanya service_role).
--
-- Per baris: `synced_hash` = sidik jari sel milik aplikasi saat Sheet dan Supabase terakhir sama (dasar penggabungan
-- tiga arah), `pending` = aplikasi mengubah baris ini dan belum dicerminkan ke Sheet. Dengan dua penanda itu, baris yang
-- perlu dikirim ke Sheet dan baris yang berubah di Sheet bisa dicari tanpa mengunduh seluruh tab.

alter table public.sheet_row add column pending boolean not null default false;
create index sheet_row_pending on public.sheet_row (tab, row_no) where pending;

-- ── ts_apply: tulisan aplikasi menandai baris sebagai pending ──────────────────────────────────────
create or replace function public.ts_apply(p_ops jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  op jsonb; v_tab text; v_rev bigint; v_row int; v_cells jsonb; v_vals jsonb; v_last int;
  v_from int; v_to int; r jsonb; i int; revs jsonb := '{}'::jsonb; tabs text[];
begin
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then return '{}'::jsonb; end if;
  if jsonb_array_length(p_ops) > 500 then raise exception 'terlalu banyak operasi' using errcode = '54000'; end if;

  select array_agg(distinct o ->> 'tab' order by o ->> 'tab') into tabs from jsonb_array_elements(p_ops) o;
  if exists (select 1 from unnest(tabs) t where t is null) then raise exception 'operasi tanpa tab' using errcode = '22023'; end if;

  foreach v_tab in array tabs loop
    insert into public.sheet_tab (tab) values (v_tab) on conflict (tab) do nothing;
    update public.sheet_tab set rev = rev + 1, updated_at = now() where tab = v_tab returning rev into v_rev;
    revs := revs || jsonb_build_object(v_tab, v_rev);
  end loop;

  for op in select * from jsonb_array_elements(p_ops) loop
    v_tab := op ->> 'tab';
    v_rev := (revs ->> v_tab)::bigint;

    if op ->> 'op' = 'set' then
      v_row := (op ->> 'row')::int;
      i := 0;
      for r in select * from jsonb_array_elements(op -> 'rows') loop
        v_cells := coalesce((select cells from public.sheet_row where tab = v_tab and row_no = v_row + i), '[]'::jsonb);
        v_cells := public.ts_trim(public.ts_splice(v_cells, (op ->> 'col')::int, r));
        insert into public.sheet_row (tab, row_no, cells, rev, pending) values (v_tab, v_row + i, v_cells, v_rev, true)
          on conflict (tab, row_no) do update set cells = excluded.cells, rev = excluded.rev, pending = true, updated_at = now();
        i := i + 1;
      end loop;

    elsif op ->> 'op' = 'clear' then
      v_from := (op ->> 'col_from')::int;
      for v_row, v_cells in
        select row_no, cells from public.sheet_row
        where tab = v_tab and row_no between (op ->> 'row_from')::int and (op ->> 'row_to')::int and cells <> '[]'::jsonb
      loop
        v_to := least((op ->> 'col_to')::int, jsonb_array_length(v_cells));
        if v_to >= v_from then
          select coalesce(jsonb_agg('""'::jsonb), '[]'::jsonb) into v_vals from generate_series(v_from, v_to);
          v_cells := public.ts_trim(public.ts_splice(v_cells, v_from, v_vals));
          update public.sheet_row set cells = v_cells, rev = v_rev, pending = true, updated_at = now() where tab = v_tab and row_no = v_row;
        end if;
      end loop;

    elsif op ->> 'op' = 'append' then
      select coalesce(max(row_no), 0) into v_last from public.sheet_row where tab = v_tab and cells <> '[]'::jsonb;
      i := 1;
      for r in select * from jsonb_array_elements(op -> 'rows') loop
        insert into public.sheet_row (tab, row_no, cells, rev, pending) values (v_tab, v_last + i, public.ts_trim(r), v_rev, true)
          on conflict (tab, row_no) do update set cells = excluded.cells, rev = excluded.rev, pending = true, updated_at = now();
        i := i + 1;
      end loop;

    else
      raise exception 'operasi tidak dikenal' using errcode = '22023';
    end if;
  end loop;

  return revs;
end $$;

-- ── Keadaan sinkronisasi (satu baris) ───────────────────────────────────────────────────────────────
create table public.sync_state (
  id boolean primary key default true check (id),
  lease_token uuid,
  lease_until timestamptz,
  next_run_at timestamptz not null default now(),
  failures integer not null default 0,
  last_error text,
  last_ok_at timestamptz,
  -- Apps Script memberi tahu "ada edit di Sheet" (tanpa data); dipakai cron untuk memutuskan perlu jalan atau tidak.
  hint_at timestamptz,
  day date not null default current_date,
  runs_today integer not null default 0
);
insert into public.sync_state (id) values (true);

create table public.sync_conflict (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  tab text not null,
  row_no integer not null,
  sheet_cells jsonb,
  db_cells jsonb,
  resolved text not null default 'supabase menang'
);
create index sync_conflict_at on public.sync_conflict (at desc);

alter table public.sync_state enable row level security;
alter table public.sync_conflict enable row level security;
revoke all on public.sync_state, public.sync_conflict from public, anon, authenticated;
grant select, insert, update, delete on public.sync_state, public.sync_conflict to service_role;
create policy "hanya server" on public.sync_state as restrictive for all to anon, authenticated using (false) with check (false);
create policy "hanya server" on public.sync_conflict as restrictive for all to anon, authenticated using (false) with check (false);

-- Ambil kunci sinkron. p_kind: 'hint' (edit Sheet, cepat), 'push' (UI -> Sheet), 'full' (rekonsiliasi penuh).
-- Menolak (null) bila: kunci masih dipegang, sedang backoff karena gagal, jatah harian habis, atau terlalu rapat.
-- 'hint' tidak menunggu jeda dasar (supaya Sheet -> UI cepat) tetapi tetap patuh pada backoff dan jatah harian.
create function public.ts_sync_acquire(p_token uuid, p_kind text default 'push', p_min_gap_seconds integer default 60, p_daily_cap integer default 1500)
returns jsonb language plpgsql set search_path = '' as $$
declare s public.sync_state;
begin
  update public.sync_state set day = current_date, runs_today = 0 where id and day <> current_date;
  update public.sync_state set lease_token = p_token, lease_until = now() + interval '4 minutes', runs_today = runs_today + 1
  where id
    and (lease_until is null or lease_until < now())
    and (failures = 0 or next_run_at <= now())
    and runs_today < p_daily_cap
    and (p_kind = 'hint' or last_ok_at is null or last_ok_at <= now() - make_interval(secs => p_min_gap_seconds))
  returning * into s;
  if not found then return null; end if;
  return to_jsonb(s);
end $$;

-- Selesai: sukses mereset kegagalan; gagal menaikkan backoff (1, 2, 4, ... maksimal 30 menit) dan menghormati Retry-After.
create function public.ts_sync_finish(p_token uuid, p_error text default null, p_retry_after_seconds integer default 0)
returns void language plpgsql set search_path = '' as $$
begin
  if p_error is null then
    update public.sync_state set lease_token = null, lease_until = null, failures = 0, last_error = null,
      last_ok_at = now(), next_run_at = now()
    where id and lease_token = p_token;
  else
    update public.sync_state set lease_token = null, lease_until = null, failures = failures + 1, last_error = left(p_error, 500),
      next_run_at = now() + make_interval(secs => greatest(p_retry_after_seconds, least(60 * power(2, least(failures, 5))::int, 1800)))
    where id and lease_token = p_token;
  end if;
end $$;

-- Tanda "ada edit di Sheet" dari Apps Script.
create function public.ts_sync_hint() returns void
language sql set search_path = '' as $$ update public.sync_state set hint_at = now() where id; $$;

-- Apakah ada pekerjaan? (cron hanya memanggil aplikasi bila ya)
create function public.ts_sync_due() returns boolean
language sql stable set search_path = '' as $$
  select (exists (select 1 from public.sheet_row where pending)
          or coalesce((select hint_at > coalesce(last_ok_at, 'epoch') from public.sync_state where id), false))
    and coalesce((select (lease_until is null or lease_until < now()) and (failures = 0 or next_run_at <= now()) from public.sync_state where id), false);
$$;

-- ── Fungsi baris untuk rekonsiliasi ─────────────────────────────────────────────────────────────────
-- Baris tertentu: [[row, cells, synced_hash, pending, rev], ...] (baris belum ada: cells [] dan hash null).
create function public.ts_rows(p_tab text, p_rows integer[]) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(n, coalesce(r.cells, '[]'::jsonb), r.synced_hash, coalesce(r.pending, false), coalesce(r.rev, 0)) order by n), '[]'::jsonb)
  from unnest(p_rows) as n left join public.sheet_row r on r.tab = p_tab and r.row_no = n;
$$;

-- Baris yang menunggu dikirim ke Sheet.
create function public.ts_pending(p_tab text, p_limit integer default 200) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(row_no, cells, synced_hash, rev) order by row_no), '[]'::jsonb)
  from (select * from public.sheet_row where tab = p_tab and pending order by row_no limit least(greatest(p_limit, 1), 500)) x;
$$;

create function public.ts_pending_tabs() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(distinct tab), '[]'::jsonb) from public.sheet_row where pending;
$$;

-- Sidik jari per baris (rekonsiliasi penuh): [[row, synced_hash], ...].
create function public.ts_hashes(p_tab text) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(row_no, synced_hash, pending) order by row_no), '[]'::jsonb)
  from public.sheet_row where tab = p_tab and cells <> '[]'::jsonb;
$$;

-- Masukkan perubahan dari Sheet: [{row, cells, hash, expect_rev}]. Baris dilewati bila di DB sudah berubah lagi
-- (rev tidak lagi sama dengan yang dibaca penggabung): perubahan aplikasi tidak boleh tertimpa tanpa sengaja.
create function public.ts_import(p_tab text, p_rows jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare v_rev bigint; r jsonb; n int := 0; skipped int := 0; v_cells jsonb;
begin
  if jsonb_array_length(p_rows) = 0 then return jsonb_build_object('imported', 0, 'skipped', 0); end if;
  if jsonb_array_length(p_rows) > 500 then raise exception 'terlalu banyak baris' using errcode = '54000'; end if;
  insert into public.sheet_tab (tab) values (p_tab) on conflict (tab) do nothing;
  update public.sheet_tab set rev = rev + 1, updated_at = now() where tab = p_tab returning rev into v_rev;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_cells := public.ts_trim(r -> 'cells');
    insert into public.sheet_row (tab, row_no, cells, rev, pending, synced_hash)
      values (p_tab, (r ->> 'row')::int, v_cells, v_rev, false, r ->> 'hash')
    on conflict (tab, row_no) do update
      set cells = excluded.cells, rev = excluded.rev, pending = false, synced_hash = excluded.synced_hash, updated_at = now()
      where public.sheet_row.rev = coalesce((r ->> 'expect_rev')::bigint, public.sheet_row.rev);
    if found then n := n + 1; else skipped := skipped + 1; end if;
  end loop;
  return jsonb_build_object('imported', n, 'skipped', skipped, 'rev', v_rev);
end $$;

-- Tandai baris selaras dengan Sheet: [[row, hash, expect_rev], ...]; hanya bila baris belum berubah lagi.
create function public.ts_mark_synced(p_tab text, p_rows jsonb) returns integer
language plpgsql set search_path = '' as $$
declare r jsonb; n int := 0;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    update public.sheet_row set synced_hash = r ->> 1, pending = false
    where tab = p_tab and row_no = (r ->> 0)::int and rev = (r ->> 2)::bigint;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create function public.ts_conflict(p_tab text, p_row integer, p_sheet jsonb, p_db jsonb) returns void
language sql set search_path = '' as $$
  insert into public.sync_conflict (tab, row_no, sheet_cells, db_cells) values (p_tab, p_row, p_sheet, p_db);
$$;

revoke all on function public.ts_apply(jsonb), public.ts_sync_acquire(uuid, text, integer, integer),
  public.ts_sync_finish(uuid, text, integer), public.ts_sync_hint(), public.ts_sync_due(),
  public.ts_rows(text, integer[]), public.ts_pending(text, integer), public.ts_pending_tabs(), public.ts_hashes(text),
  public.ts_import(text, jsonb), public.ts_mark_synced(text, jsonb), public.ts_conflict(text, integer, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.ts_apply(jsonb), public.ts_sync_acquire(uuid, text, integer, integer),
  public.ts_sync_finish(uuid, text, integer), public.ts_sync_hint(), public.ts_sync_due(),
  public.ts_rows(text, integer[]), public.ts_pending(text, integer), public.ts_pending_tabs(), public.ts_hashes(text),
  public.ts_import(text, jsonb), public.ts_mark_synced(text, jsonb), public.ts_conflict(text, integer, jsonb, jsonb)
  to service_role;
