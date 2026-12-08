-- Penjaga lockdown dan ping kesehatan (hanya service_role).
--
-- ts_lockdown_report(): daftar pelanggaran bila ada tabel public tanpa RLS, tabel/fungsi public yang bisa disentuh
-- anon/authenticated/public, atau tabel tanpa kebijakan "hanya server". Kosong = aman. Dipakai
-- scripts/verify-lockdown.ts (gagal bila tidak kosong), jadi tabel baru yang lupa dikunci langsung ketahuan.
-- ts_ping(): jawaban satu baris murah untuk /api/health.

create function public.ts_lockdown_report() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(v order by v), '[]'::jsonb) from (
    select 'tanpa RLS: ' || c.relname as v
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
    union all
    select 'hak akses tabel untuk ' || g.grantee || ': ' || g.table_name
      from information_schema.role_table_grants g
     where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated', 'PUBLIC')
    union all
    select 'tanpa kebijakan penolak: ' || c.relname
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'p')
       and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
                       and p.permissive = 'RESTRICTIVE')
    union all
    select 'fungsi bisa dijalankan ' || r.rolname || ': ' || p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      join pg_roles r on r.rolname in ('anon', 'authenticated')
     where n.nspname = 'public' and p.prokind = 'f' and has_function_privilege(r.oid, p.oid, 'EXECUTE')
    union all
    select 'fungsi bisa dijalankan PUBLIC: ' || p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0)
  ) t;
$$;

create function public.ts_ping() returns boolean
language sql stable set search_path = '' as $$ select true; $$;

revoke all on function public.ts_lockdown_report(), public.ts_ping() from public, anon, authenticated;
grant execute on function public.ts_lockdown_report(), public.ts_ping() to service_role;
