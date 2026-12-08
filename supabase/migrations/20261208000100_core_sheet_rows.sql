-- Timesheet OCS Division: inti penyimpanan.
--
-- Setiap tab Google Sheet disimpan baris demi baris (nomor baris = nomor baris di Sheet), sehingga
-- layout rancangan manager dan rumusnya tidak berubah. Aplikasi tidak pernah membaca tabel ini dari
-- browser: semua akses lewat fungsi di bawah yang hanya boleh dijalankan service_role (kunci server).
-- anon dan authenticated tidak punya hak apa pun, dan RLS "tolak semua" dipasang sebagai lapisan kedua.
--
-- Penghematan egress: setiap tab punya penghitung revisi (`rev`). Pembaca bertanya "ada yang baru
-- sejak rev N?" dan hanya mengunduh baris bila jawabannya ya (pola yang sama dengan IAP).

-- ── Penutup bawaan: tabel/fungsi baru tidak otomatis terbuka untuk API publik ──────────────────────
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on functions from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;

-- ── Tabel ───────────────────────────────────────────────────────────────────────────────────────────
create table public.sheet_tab (
  tab text primary key check (length(tab) between 1 and 60),
  rev bigint not null default 0,
  -- rev terakhir yang sudah dikirim ke Google Sheet (cermin Supabase -> Sheet)
  mirrored_rev bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table public.sheet_row (
  tab text not null references public.sheet_tab (tab) on delete cascade,
  row_no integer not null check (row_no between 1 and 20000),
  -- sel A, B, C ... (teks atau angka; tanggal dan jam berupa angka serial seperti di Sheet)
  cells jsonb not null default '[]'::jsonb check (jsonb_typeof(cells) = 'array' and jsonb_array_length(cells) <= 120),
  -- rev tab saat baris ini terakhir berubah
  rev bigint not null,
  -- sidik jari sel milik aplikasi pada saat terakhir selaras dengan Sheet (diisi oleh sinkronisasi)
  synced_hash text,
  updated_at timestamptz not null default now(),
  primary key (tab, row_no)
);
create index sheet_row_changed on public.sheet_row (tab, rev);

-- Indeks ekspresi untuk tab Input Harian (ID entri kolom P, tanggal kolom A, nama kolom B).
create index sheet_row_input_id on public.sheet_row ((cells ->> 15)) where tab = 'Input Harian';
create index sheet_row_input_date on public.sheet_row (((cells -> 0))) where tab = 'Input Harian';
create index sheet_row_input_name on public.sheet_row ((cells ->> 1)) where tab = 'Input Harian';
create index sheet_row_todo_id on public.sheet_row ((cells ->> 0)) where tab = 'To Do';

-- ── Pembantu ────────────────────────────────────────────────────────────────────────────────────────
-- Buang sel kosong di ujung kanan (perilaku Google Sheets: baris dipangkas).
create function public.ts_trim(p_cells jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare n int := jsonb_array_length(p_cells);
begin
  while n > 0 and (p_cells -> (n - 1)) in ('""'::jsonb, 'null'::jsonb) loop
    n := n - 1;
  end loop;
  if n = jsonb_array_length(p_cells) then return p_cells; end if;
  if n = 0 then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(e order by i), '[]'::jsonb)
          from jsonb_array_elements(p_cells) with ordinality as t(e, i) where i <= n);
end $$;

-- Tempelkan p_vals mulai kolom p_col (1 = A) ke p_cells, mengisi kekosongan dengan "".
create function public.ts_splice(p_cells jsonb, p_col integer, p_vals jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  have int := jsonb_array_length(p_cells);
  put int := jsonb_array_length(p_vals);
  total int := greatest(have, p_col - 1 + put);
begin
  return (
    select coalesce(jsonb_agg(
      case
        when i >= p_col and i < p_col + put then p_vals -> (i - p_col)
        when i <= have then p_cells -> (i - 1)
        else '""'::jsonb
      end order by i), '[]'::jsonb)
    from generate_series(1, total) as i
  );
end $$;

-- ── Baca: hanya unduh bila ada revisi baru ──────────────────────────────────────────────────────────
-- Hasil: {"rev": n} bila tidak berubah sejak p_since; selain itu {"rev": n, "rows": [[no, [sel...]], ...]}
-- (baris kosong tidak ikut dikirim).
create function public.ts_read(p_tab text, p_since bigint default null) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_rev bigint;
begin
  select rev into v_rev from public.sheet_tab where tab = p_tab;
  if v_rev is null then return jsonb_build_object('rev', 0, 'rows', '[]'::jsonb); end if;
  if p_since is not null and p_since = v_rev then return jsonb_build_object('rev', v_rev); end if;
  return jsonb_build_object('rev', v_rev, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_array(row_no, cells) order by row_no), '[]'::jsonb)
    from public.sheet_row where tab = p_tab and cells <> '[]'::jsonb));
end $$;

-- ── Tulis: satu transaksi, satu kenaikan rev per tab ────────────────────────────────────────────────
-- p_ops = [
--   {"op":"set","tab":"..","row":5,"col":1,"rows":[[...],[...]]},
--   {"op":"clear","tab":"..","row_from":5,"row_to":9,"col_from":1,"col_to":6},
--   {"op":"append","tab":"..","rows":[[...]]}
-- ]
-- Mengembalikan {"tab": rev}. p_origin 'app' menandai perubahan yang harus dicerminkan ke Sheet.
create function public.ts_apply(p_ops jsonb) returns jsonb
language plpgsql set search_path = '' as $$
declare
  op jsonb; v_tab text; v_rev bigint; v_row int; v_cells jsonb; v_vals jsonb; v_last int;
  v_from int; v_to int; v_len int; r jsonb; i int; revs jsonb := '{}'::jsonb; tabs text[];
begin
  if jsonb_typeof(p_ops) <> 'array' or jsonb_array_length(p_ops) = 0 then return '{}'::jsonb; end if;
  if jsonb_array_length(p_ops) > 500 then raise exception 'terlalu banyak operasi' using errcode = '54000'; end if;

  select array_agg(distinct o ->> 'tab' order by o ->> 'tab') into tabs from jsonb_array_elements(p_ops) o;
  if exists (select 1 from unnest(tabs) t where t is null) then raise exception 'operasi tanpa tab' using errcode = '22023'; end if;

  -- Kunci dan naikkan rev tiap tab sesuai urutan nama (tanpa kebuntuan antar transaksi).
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
        insert into public.sheet_row (tab, row_no, cells, rev) values (v_tab, v_row + i, v_cells, v_rev)
          on conflict (tab, row_no) do update set cells = excluded.cells, rev = excluded.rev, updated_at = now();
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
          update public.sheet_row set cells = v_cells, rev = v_rev, updated_at = now() where tab = v_tab and row_no = v_row;
        end if;
      end loop;

    elsif op ->> 'op' = 'append' then
      select coalesce(max(row_no), 0) into v_last from public.sheet_row where tab = v_tab and cells <> '[]'::jsonb;
      i := 1;
      for r in select * from jsonb_array_elements(op -> 'rows') loop
        insert into public.sheet_row (tab, row_no, cells, rev) values (v_tab, v_last + i, public.ts_trim(r), v_rev)
          on conflict (tab, row_no) do update set cells = excluded.cells, rev = excluded.rev, updated_at = now();
        i := i + 1;
      end loop;

    else
      raise exception 'operasi tidak dikenal' using errcode = '22023';
    end if;
  end loop;

  return revs;
end $$;

-- ── Perubahan sejak rev tertentu (untuk cermin ke Sheet, hanya baris yang berubah) ──────────────────
create function public.ts_changes(p_tab text, p_since bigint) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'rev', coalesce((select rev from public.sheet_tab where tab = p_tab), 0),
    'rows', coalesce((select jsonb_agg(jsonb_build_array(row_no, cells) order by row_no)
                      from public.sheet_row where tab = p_tab and rev > p_since), '[]'::jsonb));
$$;

-- ── Penguncian ──────────────────────────────────────────────────────────────────────────────────────
alter table public.sheet_tab enable row level security;
alter table public.sheet_row enable row level security;
revoke all on public.sheet_tab, public.sheet_row from public, anon, authenticated;
grant select, insert, update, delete on public.sheet_tab, public.sheet_row to service_role;
create policy "hanya server" on public.sheet_tab as restrictive for all to anon, authenticated using (false) with check (false);
create policy "hanya server" on public.sheet_row as restrictive for all to anon, authenticated using (false) with check (false);

revoke all on function public.ts_trim(jsonb), public.ts_splice(jsonb, integer, jsonb),
  public.ts_read(text, bigint), public.ts_apply(jsonb), public.ts_changes(text, bigint) from public, anon, authenticated;
grant execute on function public.ts_trim(jsonb), public.ts_splice(jsonb, integer, jsonb),
  public.ts_read(text, bigint), public.ts_apply(jsonb), public.ts_changes(text, bigint) to service_role;
