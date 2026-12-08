-- Candidate SQL only. Copy into a Supabase CLI-generated migration before replay.
-- This file does not enact any document, accept on behalf of any account, or backfill consent.
create table public.wk_legal_terms_versions (
  version text primary key check (version ~ '^[0-9]+[.][0-9]+$'),
  document_sha256 text not null check (document_sha256 ~ '^[0-9a-f]{64}$'),
  operator_name text not null check (length(btrim(operator_name)) > 0),
  effective_at timestamptz not null unique,
  unique (version, document_sha256)
);

create table public.wk_legal_terms_acceptances (
  user_id uuid not null references auth.users(id) on delete cascade,
  version text not null,
  document_sha256 text not null,
  accepted_at timestamptz not null default statement_timestamp(),
  primary key (user_id, version),
  foreign key (version, document_sha256)
    references public.wk_legal_terms_versions(version, document_sha256)
);

alter table public.wk_legal_terms_versions enable row level security;
alter table public.wk_legal_terms_acceptances enable row level security;
revoke all on public.wk_legal_terms_versions from public, anon, authenticated, service_role;
revoke all on public.wk_legal_terms_acceptances from public, anon, authenticated, service_role;

grant select on public.wk_legal_terms_versions to anon, authenticated;
grant select on public.wk_legal_terms_acceptances to authenticated;
-- No client can supply or revise the authoritative acceptance timestamp.
grant insert (user_id, version, document_sha256)
  on public.wk_legal_terms_acceptances to authenticated;

create policy wk_legal_terms_effective_read_v1
  on public.wk_legal_terms_versions for select to anon, authenticated
  using (effective_at <= statement_timestamp());

create policy wk_legal_terms_own_receipts_read_v1
  on public.wk_legal_terms_acceptances for select to authenticated
  using (user_id = (select auth.uid())
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true');

create policy wk_legal_terms_own_current_acceptance_v1
  on public.wk_legal_terms_acceptances for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select auth.jwt()->>'is_anonymous') is distinct from 'true'
    and exists (
      select 1 from (
        select v.version, v.document_sha256
        from public.wk_legal_terms_versions v
        where v.effective_at <= statement_timestamp()
        order by v.effective_at desc
        limit 1
      ) current_version
      where current_version.version = wk_legal_terms_acceptances.version
        and current_version.document_sha256 = wk_legal_terms_acceptances.document_sha256
    )
  );

comment on table public.wk_legal_terms_versions is
  'Published Terms releases, exact document SHA-256 and effective instant. No browser writes.';
comment on table public.wk_legal_terms_acceptances is
  'Account-owned explicit Terms acceptance receipts. Server timestamp; one receipt per account and version; no browser update/delete. Account retirement cascades under the current retention decision.';
