# SIGNAL — Execution Board for Codex

State legend: `[ ]` todo, `[-]` in progress, `[x]` complete, `[!]` blocked. Only mark done when evidence exists in docs/TEST_REPORT.md. Every sprint ends with a successful local build, a smoke test, and a changelog entry. Execute P0/P1 without waiting for routine user responses.

## Sprint 0 — Foundation (P0)
- [x] S0.01 Initialize WXT + React + strict TS + pnpm + Tailwind, manifest MV3, source-controlled scripts and lint/format/test config.
- [x] S0.02 Establish design tokens, typography and reusable Button/Card/Chip/EmptyState/ErrorState/Tooltip components with a11y.
- [x] S0.03 Implement newtab, popup, options and sidepanel shell with responsive layouts.
- [x] S0.04 Set up Vitest, browser extension E2E fixture, mock feed server, CI workflow (local/no cloud secrets).
- [x] S0.05 Document install instructions, permission model and baseline threat model.
**Exit:** unpacked Chrome build loads and navigates all surfaces; basic tests run.

## Sprint 1 — Sources & ingestion (P0)
- [x] S1.01 Dexie schema, indexes, migration tests, storage wrappers, atomic updates.
- [-] S1.02 Source CRUD, enable/disable/remove actions, optional host permission acquisition/revocation, and clear permission failures. Groups remain follow-up.
- [-] S1.03 URL validation, feed autodiscovery, preview and add confirmation.
- [x] S1.04 RSS and Atom adapters and fixtures; common vendor feed mapping; robust date handling.
- [-] S1.05 HTTP fetch timeout, content-size cap, ETag and Last-Modified, rate-limit logic, source health.
- [-] S1.06 MV3 alarm scheduler (hourly), startup catch-up, manual refresh, restart-safe checkpoints and idempotent writes.
- [x] S1.07 Dedup and conservative canonicalization with source provenance.
**Exit:** at least 10 diverse approved fixture/real feeds can be ingested; failures isolated; reload persists articles.

## Sprint 2 — Intelligence filters & UI (P0)
- [-] S2.01 Topic CRUD, include/exclude phrases, Arabic/English normalization, strict/source-only modes.
- [x] S2.02 Explainable deterministic rank and `why shown` per card.
- [-] S2.03 New Tab editorial feed, source/topic chips, search, status filters and loading/empty/error variants.
- [-] S2.04 Read/unread/hidden/saved/note models; keyboard navigation; hide undo is implemented. Read undo remains follow-up.
- [x] S2.05 Retention cleanup excludes saved/annotated and protects reading state.
- [x] S2.06 Source health diagnostics, stale/error/disabled source presentation, and live local count dashboards.
- [ ] S2.07 Full regression + offline + hostile-input + RTL tests.
**Exit:** approved-source guarantee, reliable filters, polished keyboard-accessible daily-use feed.

## Sprint 3 — Reader workflow + Notion archive (P1)
- [-] S3.01 Popup follow-site and save-current-page workflow with activeTab scoped permission.
- [ ] S3.02 Side panel compact feed, saved queue, note editor and contextual actions.
- [x] S3.03 OPML import/export; JSON data export/import with schema version and non-destructive merge.
- [-] S3.04 Notion user-supplied integration token, setup wizard, database/data source schema guide, disconnect flow.
- [-] S3.05 Notion mapping, canonical URL duplicate check, local-first durable outbox, retry and rate limits.
- [x] S3.06 Sync state labels and retry UI, mock integration tests, and local Notion setup/disconnect instructions.
- [-] S3.07 Daily digest snapshot, in-browser notification opt-in, digest per user timezone with missed-run behavior.
**Exit:** save is immediate offline; mock Notion sync succeeds exactly once after failure/retry; import/export verified.

## Sprint 4 — Release hardening (P1)
- [ ] S4.01 Source quality audit and permissions/security review, no credential leaks or unapproved requests.
- [ ] S4.02 Accessibility audit keyboard/focus/contrast/reduced motion/RTL + remediation.
- [ ] S4.03 Performance audit: startup, large feed virtual list if needed, memory/retention, no request storm.
- [-] S4.04 E2E Chrome unpacked extension on clean profile; fetch → filter → read → save → note → restart → mock Notion.
- [ ] S4.05 User docs, limitations, troubleshooting, changelog, screenshot evidence, release checklist.
- [x] S4.06 Final verified build artifact; publication and live credentials remain separate user actions.
**Exit:** all P0/P1 acceptance pass and build is installable from local disk.

## Sprint 5 — Optional independent enhancements (P2)
- [ ] S5.01 Reader mode on user request and publisher-permitted content only; no persistent full-text cache.
- [ ] S5.02 Selected text highlights and Notion page block mapping.
- [ ] S5.03 Opt-in click-to-collect X list/profile content already displayed in the current page, only if platform terms and permitted extension behavior allow it; fallback manual share/save.
- [ ] S5.04 Opt-in on-device or BYO-key AI summaries/tags and creator drafts (no secrets or personal notes shared by default).
- [ ] S5.05 Opt-in Supabase authentication/RLS/sync design and conflict tests if user later needs sync.
- [ ] S5.06 Source health insights, smart follow suggestions (never auto-follow), topic tuning preview.
**Exit:** optional features independently toggled off without breaking P0/P1. No false claims about unsupported external integrations.

## Review/repair loop
After each task: `lint → typecheck → targeted tests → build → reviewer check`. After each sprint: full suite + browser smoke + `docs/TEST_REPORT.md` update. Create regression test for every fixed bug. If 3 unsuccessful repair attempts, create blocker with impact, reproduction, relevant logs, fallback, and proceed to another unblocked task. End only with final gate report or clear external blocker report.
