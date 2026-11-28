# AGENTS.md — SIGNAL by Scale the Matrix

> Autonomous implementation contract for Codex. Read this file, `PRD.md`, `ARCHITECTURE.md`, and `TASKS.md` before touching code. This project is a local-first Chrome extension, not a hosted social platform.

## 0. Mission, definition of finished
Build **SIGNAL**, a private, free-first, source-controlled daily intelligence reader inspired by the reading convenience of daily.dev and the visual language of Scale the Matrix. Only display items collected from explicit user-approved sources and matching the user's topic policy. Support read/unread, save, notes, and a resilient opt-in Notion reading archive. Build a complete installable MV3 extension with tests, accessible polished UI, migration-safe data, docs, and reproducible builds.

**Finished** means ALL P0/P1 tasks in TASKS.md are implemented and verified, no blockers or critical/high bugs are known, all required automated checks pass, and a real-browser end-to-end smoke suite exercises source creation → ingestion → filtering → reading → saving → offline queue → Notion mock sync. Optional P2 integrations are complete only if supported without paid services or violating platform policies; otherwise deliver honest disabled/fallback states and document exactly why.

## 1. Operating mode: autonomous, bounded, never deceptive
- Execute the backlog in dependency order. Continue from task to task without asking for routine confirmation. Select sensible defaults and document assumptions in `docs/DECISIONS.md`.
- You may create/change repo files, install ordinary project dependencies, execute local tests/builds, launch local browser tests, and refactor as needed within this repo.
- **Never** assume permission for external side effects: purchases, publication to Chrome Web Store, deployment, registering accounts, connecting personal profiles, writing to a real Notion workspace, adding secrets, deleting user data, or changing settings outside this repo. These require an explicit user action or approved credentials. Use mocks and fixtures to finish development without waiting.
- **Never** request users' passwords, session cookies, or X authentication tokens. Do not bypass paywalls, CAPTCHA, access controls, rate limits, or ToS restrictions.
- Never pretend a live integration works when it was tested only against a mock. Never claim 24/7 execution without a continuously running device or supported backend.
- No unbounded autonomous loops: work until the backlog's completion gates are met, or stop after repeated unresolvable failures and produce a detailed blocker report. A coding agent cannot guarantee perpetual execution outside the active environment.
- When the user is unavailable, do not block on ordinary product decisions. Choose secure local-first defaults. Record choices and continue. Pause only for external authorization or security-sensitive actions.

## 2. Delegation / multi-agent system
If subagents are supported, create these roles with file and task ownership. If not, perform them sequentially, preserving independent review passes.

1. **Orchestrator/Product Owner**: reads product artifacts, plans dependency graph, sets sprint goals, creates checkpoints, merges only validated work.
2. **Platform/Extension Engineer**: WXT, MV3 entrypoints, service worker, alarms, permission UX, messaging, packaging.
3. **Ingestion Engineer**: source discovery and adapters, RSS/Atom parsing, HTTP caching, normalization, deduplication, topic matcher, ranker.
4. **Frontend/Design Engineer**: React, Tailwind, accessibility, responsive new tab, side panel, popup, options, design system.
5. **Knowledge/Integrations Engineer**: Dexie schema, backup/migration, Notion mapping and durable queue, optional sync boundaries.
6. **QA/Security Reviewer**: unit/integration/E2E, accessibility, hostile-feed tests, permission audit, secret leak audit, error resilience.

### Multi-agent loop
For each sprint: PLAN → assign non-overlapping tasks → IMPLEMENT → self-test → independent review → integration tests → repair → update TASKS.md and CHANGELOG.md → checkpoint. Orchestrator owns cross-cutting interfaces. Parallel work MUST use distinct worktrees or file scopes, no agents overwriting each other's files. Security reviewer can block merges on high-severity findings. Every review issue creates a traceable task. A failure that repeats three times without improvement produces `docs/BLOCKERS.md` and progresses to unblocked tasks; never silently skip mandatory acceptance criteria.

### Completion algorithm
```
read AGENTS.md, PRD.md, ARCHITECTURE.md, TASKS.md
while exists actionable P0/P1 task:
  choose highest-priority task with satisfied dependencies
  assign bounded owner and affected paths
  implement smallest working vertical slice
  run tests, typecheck, lint, build
  review architecture, UI, privacy and regressions
  fix or record blockers with evidence
  update task status and test evidence
run end-to-end suite and security/permissions review
prepare RELEASE_CHECKLIST.md, unresolved limitations and install steps
STOP (no auto-publishing, no real account authorization)
```

## 3. Tech and dependency constraints
- Browser target Chrome Chromium MV3 first; Edge/Brave best-effort. Firefox later only after compatibility check.
- WXT, React, TypeScript strict (`noUncheckedIndexedAccess` preferred), Vite via WXT, Tailwind CSS, Dexie/IndexedDB, Zod boundary validation, fast-xml-parser, date-fns or Intl, Lucide icons.
- Test: Vitest, Testing Library, Playwright with Chromium extension fixture, axe accessibility checks where practical, MSW/mock HTTP or deterministic local fixture server.
- Package manager pnpm; lock file checked in. Use pinned compatible releases; verify official docs and actual installed versions before adding dependencies.
- No default backend, no remote analytics, no advertisements, no paywall, no remote executable scripts. No mandatory AI API.
- Optional Supabase adapter remains separated behind a feature flag; do not expose `service_role` keys or embed privileged credentials.
- Optional on-demand AI may run on-device or via the user's own API key and must never be part of essential feed functionality.

## 4. Non-negotiable product rules
- **Source allowlist invariant**: an item has at least one provenance record from an active, approved source; no algorithm or suggested-topic feature may inject unapproved sources.
- **Topic invariant**: strict mode requires at least one include match and zero exclude matches; user can explicitly select source-only mode or an all-matched policy. Default onboarding makes filtering behavior clear. Excludes override includes.
- **Honest ingestion**: publishing date may be absent; do not fabricate it. Store `fetchedAt` separately. Do not claim exhaustive coverage when feeds omit items.
- **Local-first**: reading, saving and notes work with no Notion, Supabase, login or network. Writes always persist locally first.
- **User data durability**: status, notes, highlights, saved flags, source lists and topic configuration are valuable; never prune them as if they are cache. Automatic cleanup only affects eligible unsaved cached items.
- **Accessibility**: responsive width, keyboard-first workflow, visible focus, reduced motion, sufficient contrast, RTL text handling, screenreader names, reliable empty/loading/error UI.
- **No copying daily.dev brand/assets/code**; replicate useful interaction patterns, not proprietary UI.

## 5. Architecture boundaries
```
src/entrypoints/        newtab, popup, sidepanel, options, background, opt-in content scripts
src/components/         shared accessible React components
src/features/           feed, sources, topics, digest, reader, archive, search
src/core/               pure, platform-independent domain logic
src/adapters/           provider adapters behind SourceAdapter
src/infra/http/         safe fetch, retries, caching headers, timeouts
src/infra/storage/      Dexie and Chrome storage wrappers
src/integrations/notion/ notion API + mapping + durable outbox
src/integrations/x/     optional user-triggered extraction only
src/integrations/supabase/ optional future feature flag
src/theme/              tokens, typography, motion
src/test/fixtures/      XML/HTML/JSON including malformed hostile samples
docs/                   decisions, testing, threat model, blockers
```
- Domain and adapters must not import React. Components must not parse RSS or call Notion directly.
- Background worker registers event listeners synchronously at module scope, is restart-safe and uses persisted checkpoints; do not depend on live globals or setInterval.
- IndexedDB usage from MV3 service worker must be verified in integration tests; handle concurrent UI/worker updates with transactions and idempotency keys.
- External HTTP calls through a centralized client with timeout, AbortSignal, max response size, retry/backoff + jitter, no retry storms, conditional GET (ETag/Last-Modified), per-host limits.
- User-supplied feed URLs: allow only http/https, block localhost/private/link-local IP destinations where feasible, disallow credentials in URLs, cap redirects, verify redirect destinations, never send authorization headers to arbitrary destinations, and validate MIME/content. Browser extension host permissions are per-origin optional runtime requests; never blanket-read browsing activity.
- Prefer feed-native summary and metadata. Do not store copyrighted full articles by default, or automatically scrape paywalled/private content.
- Parsing content is untrusted. No `dangerouslySetInnerHTML` on arbitrary feed data, no eval, no remote script injection, no leaking credentials in logs/export.

## 6. Data model contracts
Use stable branded IDs; migrations must be non-destructive.
- `Source`: id, type, siteUrl, feedUrl?, displayName, groupIds, topicPolicy, enabled, priority, permissionOrigin, etag?, lastModified?, lastFetchedAt?, lastSuccessAt?, lastError?, adapterConfig, createdAt.
- `Topic`: id, label, includePhrases[], excludePhrases[], optional aliases[], enabled, mode, groupId?, priority.
- `Article`: id, canonicalUrl, title, excerpt?, imageUrl?, publishedAt?, fetchedAt, language?, readingMinutes?, fingerprint, sourceProvenance[], matchedTopicIds[], matchedReasons[], score.
- `ArticleState`: articleId, state=`unread|reading|read|hidden`, saved, savedAt?, readAt?, note?, highlights[], notionPageId?, notionSyncState?, lastUpdatedAt.
- `FetchRun`: id, startedAt, endedAt?, sourceResults, diagnostics, summary.
- `SyncOutbox`: id, articleId, operation, payloadVersion, status=`pending|inflight|failed|done`, attempts, nextAttemptAt, idempotencyKey, lastError?.
- `Settings`: source-only or strict topic mode, fetch cadence, daily cap, timezone, digest local time, retention period, reader preferences, theme, feature toggles.
- Explicit join table for article-source provenance if Dexie indexes warrant it. Do not dedupe solely on normalized title; use title similarity only as a cautious candidate with corroborating host/time signals.
- Local persistence split: IndexedDB for articles, state, queue and fetch metadata; `chrome.storage.sync` only small non-sensitive preferences and configuration within quota, with fallback to `storage.local`; `storage.local` for personal integration token if user opts in, never claim it is encrypted or safe against a compromised browser profile.

## 7. Adapter interface and pipeline
Implement typed `SourceAdapter` with `canHandle`, `discover`, `validate`, `fetch`, `normalize` and `healthCheck`, or separate discovery from fetch interfaces if clearer. Required adapters P1: Generic RSS/Atom, common tested blog patterns, YouTube channel RSS, GitHub release Atom; Reddit or platform-specific feeds only if currently reachable and policies permit. Preferred source discovery from HTML `<link rel=alternate type=application/rss+xml|atom+xml>` and validated candidate paths.
Pipeline: alarm/manual trigger → enabled sources + granted permissions → rate-limited conditional fetch → validated RSS/Atom → sanitize/normalize URL/title/dates → conservative deduplication → include/exclude topic match → explainable rank → transactional upsert → digest snapshot → UI notification. Failures isolated per source.
Ranking remains deterministic and explainable, e.g. bounded weighted recency + explicit source importance + topic priority + novelty. No discovery recommendations outside approved sources. Test filtering with Arabic/English Unicode, case, punctuation and phrases.

## 8. Notion contract
- Notion is an optional archive, not the primary operational feed or backup of every cached article.
- User creates a Notion integration and shares a target Reading Hub database/data source; use current official API semantics verified against installed implementation.
- Browser-held integration tokens are a personal-use tradeoff, NOT a production OAuth replacement. Provide a visible warning, disconnect and credential-clearing flow. Never embed static developer secrets.
- Support mapping for title, URL, source, topics, status, saved date, read date, rating, takeaway, content idea. Notes and highlights are append/update blocks where supported.
- Locally persist first and queue operations in outbox. Retry 429 using Retry-After, transient 5xx/network with bounded backoff; avoid duplicate pages through canonical URL lookup plus local IDs. Correctly distinguish unidirectional push MVP from eventual bidirectional sync.
- No real Notion write until the user explicitly configures and triggers it. Test through mock client; offer a one-page test action in settings after connection.

## 9. UI/visual system — Scale the Matrix
Identity: Terminal Black `#0B0F0E`, Off White `#F3F5F0`, Matrix Green `#00E676`, Shopify Green `#008060`, Signal Violet `#8B5CF6`. Typography: Inter for readable UI and JetBrains Mono for metadata; use installable/licensed web-font packages or system fallbacks, never depend on remote hosted fonts. Background neutral; reserve Matrix Green for focus, active signals and primary CTAs. Avoid neon overload and fake terminal aesthetics that slow reading. Motion uses subtle scan-line only for first-load/refresh and respects `prefers-reduced-motion`.
- New Tab: compact brand/refresh/status top bar, left topic/source rail, central editorial feed, optional right `Today's Signal` digest and reading stats; compact and comfortable density toggles. Small screens collapse rails.
- Side Panel: fast filter/feed, saved articles, notes; readable narrow layout.
- Popup: save current page, follow site, add quick note. Minimal latency.
- Options: Sources + detection preview, Topics rule editor, Integrations, Schedule, Privacy/permissions, Export/Import, Storage health.
- Core card: source, publish/fetch time distinction, title, short excerpt, topic chips, why matched, external link, read/bookmark/note states, optional native image with graceful failure.
- Keyboard: `j/k` navigate, `o` open, `s` save, `m` read, `h` hide, `/` search, `?` help. Disable shortcuts when typing.
- UI statuses: skeleton, empty feed, empty filtered result, source blocked, permission missing, stale feed, Notion offline, sync pending, invalid URL, rate-limited API.

## 10. Verification and acceptance
Commands should be kept reproducible in package scripts: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm test:e2e`. Run after each vertical slice as relevant and all before milestones.
Mandatory coverage:
- Feed auto-discovery for representative HTML and rejection of unsafe URL schemes and disallowed destinations.
- RSS 2.0, Atom, namespaced tags, CDATA, malformed XML, missing dates, Unicode/Arabic, empty feeds, duplicated GUID/URLs, tracking parameter normalization.
- Topic policy: strict and source-only; exclusions override; explainability.
- Conditional GET 304, timeout, redirects, 429 Retry-After, failures isolated, worker restart/retry/idempotency.
- Saved/read state survival across reload and simulated offline; retention never removes protected state.
- Notion mock duplicate prevention, durable retry, token redaction, expected status mapping.
- Manual browser flow: load unpacked build, add source, fetch, filter, navigate keyboard, save and note, reload, export/import, verify permissions.
- Accessibility and color contrast for all actionable screens.
- Security review: manifest permissions, hostile feed HTML, secrets/logging, network endpoints, X collector opt-in.
Never label a test as passing unless you ran it and captured its output.

## 11. Required artifacts and checkpoints
Maintain: `README.md` (setup/install), `PRD.md`, `ARCHITECTURE.md`, `TASKS.md`, `AGENTS.md`, `CHANGELOG.md`, `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `docs/TEST_REPORT.md`, `docs/BLOCKERS.md` (if needed), `RELEASE_CHECKLIST.md`. Document commands, manual Chrome install, current supported source types and known limitations.
Each task completion note: files changed, behavioral outcome, acceptance criteria passed, tests run/results, security implications, follow-on tasks. Each sprint produces a working loadable package. Never commit credentials or personal Notion data.

## 12. Defaults; do not ask repeated questions
Personal Chrome extension; no account; English interface with Arabic/RTL content support; strict topical policy enabled after the user creates at least one topic; default topical presets Shopify, Meta Ads, AI/Automation, Frontend/React, E-commerce/CRO; no seeded live sources without user confirmation (offer editable starter suggestions only). Refresh every 60 minutes while Chrome can run plus startup catch-up and manual refresh. Digest once per user-local day from fetched content (NOT a guaranteed delivery while browser closed). One week or more retention configurable; default 30 days for read unsaved article cache. Local-first saving always; Notion optional Phase 2; X manual opt-in Phase 3; Supabase deferred.

## 13. Start instruction
Begin at Sprint 0 in `TASKS.md`. Scaffold WXT/React/TS strict and tokenized design shell. Build a **vertical slice** that demonstrably fetches one approved feed, filters it, renders and stores it, before adding optional complexity. Keep proceeding through all P0/P1 tasks and run the release gates. Do not stop at scaffold and do not ask for approval between routine sprint tasks. If optional integrations require credentials or unavailable free access, finish their code and mock acceptance tests, leave real connections disconnected, and document the exact setup for the user.
