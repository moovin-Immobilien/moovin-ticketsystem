-- Livetest 09.12.2026: Rückmeldung der AMs zur KI-Antwort (Freitext + Art), damit Fehler gesammelt und ausgewertet werden können.
create table if not exists ticket.draft_feedback (
  id           bigserial primary key,
  ticket_id    bigint not null references ticket.tickets(id) on delete cascade,
  draft_id     bigint references ticket.drafts(id) on delete set null,
  kind         text not null default 'sonstiges' check (kind in ('inhalt_falsch','fehlt_etwas','zu_viel','ton_stil','anliegen_falsch','keine_antwort','sonstiges')),
  body         text not null check (length(body) between 1 and 4000),
  agent_email  text not null,
  created_at   timestamptz not null default now()
);
create index if not exists draft_feedback_ticket_idx on ticket.draft_feedback (ticket_id, created_at);
create index if not exists draft_feedback_created_idx on ticket.draft_feedback (created_at);

-- RLS wie in Migration 014: Policy nur für die App-Rolle, falls es sie gibt (lokal/E2E nicht)
alter table ticket.draft_feedback enable row level security;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'ticket_app') then
    drop policy if exists app_all on ticket.draft_feedback;
    create policy app_all on ticket.draft_feedback for all to ticket_app using (true) with check (true);
    grant select, insert, update, delete on ticket.draft_feedback to ticket_app;
    grant usage, select on sequence ticket.draft_feedback_id_seq to ticket_app;
  end if;
end $$;
