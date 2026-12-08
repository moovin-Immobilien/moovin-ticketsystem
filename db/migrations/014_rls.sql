-- Zweite Sicherung für die Datenbank (Livetest 08.12.2026).
--
-- Stand vorher: Die Schemas ticket und mock_moovin sind über die Supabase-API nicht erreichbar – die API-Rollen anon,
-- authenticated und service_role haben weder USAGE auf die Schemas noch Rechte auf die Tabellen. Zeilensicherheit (RLS)
-- sorgt dafür, dass das auch dann so bleibt, wenn später jemand ein Schema freigibt oder Rechte vergibt:
-- Ohne Policy gibt es keine Zeile.
--
-- Die App greift mit der Rolle ticket_app zu (kein Eigentümer, kein BYPASSRLS) und bekommt als einzige Rolle eine Policy.
-- Migrationen laufen als Eigentümer und sind von RLS ausgenommen. Lokal (E2E) gibt es ticket_app nicht – dort verbindet
-- sich die App als Eigentümer; die Policy wird deshalb nur angelegt, wenn die Rolle existiert.
--
-- Regel für neue Tabellen: in derselben Migration RLS einschalten und die Policy anlegen (siehe CLAUDE.md).

do $$
declare
  t record;
  app boolean := exists (select 1 from pg_roles where rolname = 'ticket_app');
begin
  for t in select schemaname, tablename from pg_tables where schemaname in ('ticket', 'mock_moovin') order by 1, 2 loop
    execute format('alter table %I.%I enable row level security', t.schemaname, t.tablename);
    execute format('drop policy if exists app_all on %I.%I', t.schemaname, t.tablename);
    execute format('drop policy if exists app_select on %I.%I', t.schemaname, t.tablename);
    execute format('drop policy if exists app_insert on %I.%I', t.schemaname, t.tablename);
    if not app then continue; end if;
    if t.schemaname = 'ticket' and t.tablename = 'audit_log' then
      -- Audit-Log ist insert-only: lesen und anfügen, nie ändern oder löschen
      execute 'create policy app_select on ticket.audit_log for select to ticket_app using (true)';
      execute 'create policy app_insert on ticket.audit_log for insert to ticket_app with check (true)';
    else
      execute format('create policy app_all on %I.%I for all to ticket_app using (true) with check (true)', t.schemaname, t.tablename);
    end if;
  end loop;
end $$;

-- Das Migrationsprotokoll liegt im Schema public, das Supabase über die API anbietet: RLS an (ohne Policy) und die
-- Standardrechte der API-Rollen (TRUNCATE, REFERENCES, TRIGGER) entziehen. Lokal gibt es diese Rollen nicht.
alter table public.schema_migrations enable row level security;
do $$
declare r record;
begin
  for r in select rolname from pg_roles where rolname in ('anon', 'authenticated', 'service_role') loop
    execute format('revoke all on table public.schema_migrations from %I', r.rolname);
    execute format('revoke all on schema ticket, mock_moovin from %I', r.rolname);
    execute format('revoke all on all tables in schema ticket, mock_moovin from %I', r.rolname);
    execute format('revoke all on all sequences in schema ticket, mock_moovin from %I', r.rolname);
  end loop;
end $$;

-- Trigger-Funktionen mit festem Suchpfad (Supabase-Hinweis „Function Search Path Mutable“). Beide nutzen nur
-- eingebaute Funktionen aus pg_catalog, das immer durchsucht wird.
alter function ticket.knowledge_tsv() set search_path = '';
alter function ticket.audit_log_readonly() set search_path = '';
