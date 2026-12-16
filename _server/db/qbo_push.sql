-- QuickBooks drafts: one row per app invoice put into QuickBooks, so the same invoice is never made twice.
-- Server only (the qbo edge function uses the service role). Same rules as qbo_conn, qbo_state and qbo_log:
-- RLS on, no policies, anon and authenticated get nothing.
-- NOT APPLIED. Apply only on Daniel's yes, before the qbo function with drafts is deployed.

create table if not exists public.qbo_push (
  env        text        not null check (env in ('sandbox', 'production')),
  realm      text        not null, -- hash of the QuickBooks company id, never the id itself
  bill_id    text        not null,
  state      text        not null check (state in ('pending', 'done', 'failed')),
  request_id text        not null,
  attempt    integer     not null default 1,
  qbo_type   text        check (qbo_type in ('invoice', 'estimate')),
  qbo_id     text,
  doc_no     text,
  total      numeric(12, 2),
  pid        text        not null,
  at         timestamptz not null default now(),
  note       text,
  primary key (env, realm, bill_id)
);

alter table public.qbo_push enable row level security;
alter table public.qbo_push add column if not exists payload_hash text;
revoke all on table public.qbo_push from public, anon, authenticated;
grant select, insert, update, delete on public.qbo_push to service_role;

-- Undo:
-- drop table if exists public.qbo_push;
