-- Egress lebih hemat lagi:
--  * ts_read(tab, since): bila penelepon sudah punya salinan pada rev `since`, hanya baris yang berubah sesudahnya
--    yang dikirim (`delta`, termasuk baris yang dikosongkan), bukan seluruh tab. Penelepon tanpa salinan menerima `rows`.
--  * ts_tail(tab, n): n baris terakhir saja (Log Aktivitas yang terus tumbuh tidak perlu diunduh penuh).

create or replace function public.ts_read(p_tab text, p_since bigint default null) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_rev bigint;
begin
  select rev into v_rev from public.sheet_tab where tab = p_tab;
  if v_rev is null then return jsonb_build_object('rev', 0, 'rows', '[]'::jsonb); end if;
  if p_since is not null and p_since = v_rev then return jsonb_build_object('rev', v_rev); end if;
  if p_since is not null and p_since < v_rev then
    return jsonb_build_object('rev', v_rev, 'delta', (
      select coalesce(jsonb_agg(jsonb_build_array(row_no, cells) order by row_no), '[]'::jsonb)
      from public.sheet_row where tab = p_tab and rev > p_since));
  end if;
  return jsonb_build_object('rev', v_rev, 'rows', (
    select coalesce(jsonb_agg(jsonb_build_array(row_no, cells) order by row_no), '[]'::jsonb)
    from public.sheet_row where tab = p_tab and cells <> '[]'::jsonb));
end $$;

-- Baris terakhir yang terisi, terbaru lebih dulu: [[row, cells], ...].
create function public.ts_tail(p_tab text, p_limit integer default 150) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(row_no, cells) order by row_no desc), '[]'::jsonb)
  from (select row_no, cells from public.sheet_row
        where tab = p_tab and cells <> '[]'::jsonb
        order by row_no desc limit least(greatest(p_limit, 1), 1000)) x;
$$;

revoke all on function public.ts_tail(text, integer) from public, anon, authenticated;
grant execute on function public.ts_tail(text, integer) to service_role;
