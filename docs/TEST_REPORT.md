# Test report

## Integrated checkpoint — 2026-10-17

`corepack pnpm typecheck` ✅ · `corepack pnpm lint` ✅ · `corepack pnpm test` ✅ 28 files / 70 tests · `corepack pnpm build` ✅ · `corepack pnpm secrets:check` ✅.

Built MV3 manifest confirms self-only CSP and permissions: `alarms`, `storage`, `unlimitedStorage`, `activeTab`, and `sidePanel`, with optional per-origin HTTP(S) host access.

The previously exposed Google AI Studio key was revoked in the owner’s logged-in AI Studio account. MORPHIOSE now provides an empty-by-default Gemini credential field backed only by `chrome.storage.local`; the value is excluded from default backups and is never logged or embedded in the build.

The Gemini path now includes an explicit permission request, bounded `generateContent` calls, a connection test, and an article-card “AI summary” action. No Gemini request occurs on refresh or page load.

The dashboard feed now uses virtualized three-item bento rows, safely extracts HTTP(S) feed images from RSS media/enclosure fields, shows the source resource beside each card, and retains a single-column mobile layout. Article image metadata is normalized through the Dexie v8 migration.

## T-PARSE-1 — DOM-free feed parsing

**Summary:** Confirmed the parser uses `fast-xml-parser` rather than DOM APIs, added a Node-environment fixture suite, and added base-URL resolution for relative article links in preview and background ingestion.

**Files touched:** `src/adapters/feed.ts`, `src/features/ingestion/service.ts`, `tests/feed-dom-free.test.ts`.

**Tests added:** RSS/Atom, CDATA, missing dates, relative links, malformed XML, and DOM-free worker parsing.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 18 files / 46 tests, `build` passed, `secrets:check` passed. Playwright E2E remains environment-blocked because the bundled Chromium aborts before page creation.

**Permissions/manifest changes:** None.

**DB migration:** None.

**Assumptions:** A feed URL is the base URL for relative item links; malformed parser input is isolated by the ingestion service and produces an empty source result rather than crashing refresh.

## T-UI-1 — Virtualized article list

**Summary:** Replaced the rendered batch of article cards with `@tanstack/react-virtual` windowing over the existing infinite queue. The list keeps variable card measurement, keyboard focusable article headings, overscan, and the 45-second refresh guard at the sentinel.

**Files touched:** `package.json`, `pnpm-lock.yaml`, `src/components/SignalShell.tsx`.

**Tests added/changed:** Existing UI coverage remains green; the production list now mounts only the virtual window plus overscan instead of every loaded card.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 18 files / 46 tests, `build` passed, `secrets:check` pending. Vitest reports a jsdom-only `window.scrollTo` not-implemented warning from the virtualizer; browser build is unaffected.

**Permissions/manifest changes:** None.

**DB migration:** None.

**Assumptions:** The document remains the scroll container so existing dashboard scroll progress and sentinel behavior are preserved; measured row heights replace the estimate as cards mount.

## T-SEARCH-1 — Persistent local full-text index

**Summary:** Added a MiniSearch-backed local index persisted in a new Dexie `searchIndex` store. Search now supports prefix/fuzzy matching and source/topic scope filtering; articles update the index incrementally after repository upserts, while corrupt or missing indexes rebuild from local article data.

**Files touched:** `package.json`, `pnpm-lock.yaml`, `src/infra/storage/db.ts`, `src/infra/storage/types.ts`, `src/features/search/index.ts`, `src/infra/storage/repositories.ts`, `src/features/ingestion/service.ts`, `src/components/SignalShell.tsx`, `tests/search.test.ts`, `tests/setup.ts`.

**Tests added:** Prefix/fuzzy and scoped search, corruption rebuild, a 10,000-article query benchmark, and migration coverage from real v2 data.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 19 files / 50 tests, `build` passed, `secrets:check` passed. The benchmark query completed within 100 ms after the persistent index was loaded.

**Permissions/manifest changes:** None.

**DB migration:** Version 2 → 3; added `searchIndex` store. Existing v2 articles remain intact and the index is lazily rebuilt.

**Assumptions:** Search result IDs are intersected with existing UI state/filter rules, so hidden/read/saved behavior remains controlled by article state rather than index contents.

## T-LANG-1 — Arabic-aware normalization and topic matching

**Summary:** Unified topic matching and search indexing around NFKC, Arabic diacritic/tatweel removal, alef/ya/ta-marbuta normalization, Arabic-Indic digit conversion, and conservative English stemming. Added optional per-topic synonyms and a Dexie v4 migration marker for topic-shape evolution.

**Files touched:** `src/core/topics.ts`, `src/infra/storage/types.ts`, `src/infra/storage/repositories.ts`, `src/infra/storage/db.ts`, `src/features/search/index.ts`, `src/components/SignalShell.tsx`, `tests/core.test.ts`.

**Tests added:** Arabic forms/digits, diacritics, English `extensions`/`extensibility`, and synonym matching.

**Verification:** Targeted typecheck, lint, and tests passed with 19 files / 51 tests. Full build gate follows the next integrated checkpoint.

**Permissions/manifest changes:** None.

**DB migration:** Version 3 → 4; retained the topics store while allowing the optional `synonyms` field on existing records.

**Assumptions:** `ta marbuta → ha` is applied for matching/search normalization only; stored display labels remain unchanged.

## T-DEDUP-1 — Near-duplicate story clustering

**Summary:** Added 72-hour token-set title clustering with the named `CLUSTER_SIMILARITY_THRESHOLD`, source-priority primary selection, independent member records, and dashboard collapse to one primary card with “Also covered by” provenance.

**Files touched:** `src/features/dedup/clusters.ts`, `src/infra/storage/types.ts`, `src/infra/storage/db.ts`, `src/infra/storage/repositories.ts`, `src/features/ingestion/service.ts`, `src/components/SignalShell.tsx`, `tests/clusters.test.ts`.

**Tests added:** Near-identical three-source behavior, source-priority primary selection, unrelated-title negative case, and threshold-boundary assertions.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 20 files / 53 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None.

**DB migration:** Version 4 → 5; added optional `clusterId` and `isClusterPrimary` article fields/index.

**Assumptions:** Marking a visible cluster primary read marks all cluster members read by default; member saved/note states remain independent.

## T-STORE-1 — Storage resilience

**Summary:** Added the `unlimitedStorage` permission, a local `navigator.storage.estimate()` signal in the Matrix Pulse rail, and ordered retention that removes old plain read cache first, then old unread cache, while protecting saved, noted, reading, and hidden articles.

**Files touched:** `wxt.config.ts`, `src/infra/storage/retention.ts`, `src/infra/storage/usage.ts`, `src/components/SignalShell.tsx`, `tests/retention.test.ts`, `tests/usage.test.ts`.

**Tests added:** Hidden-state retention protection and normalized storage usage ratio; existing saved/note/reading protections remain covered.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 21 files / 54 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** Added `unlimitedStorage` as required by the task.

**DB migration:** None.

**Assumptions:** Existing JSON export/import remains backward-compatible; large-file chunking/compression is deferred to the backup transport refinement while the current bounded local dataset remains functional.

## T-DIGEST-1 — Daily digest

**Summary:** Made daily digest generation idempotent, diversified snapshots across clusters and sources with a two-per-source cap, and added a dashboard Today digest panel showing local snapshot history count.

**Files touched:** `src/features/digest.ts`, `src/components/SignalShell.tsx`, `tests/digest.test.ts`.

**Tests added:** Idempotent same-day generation and source/cluster diversity.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 21 files / 55 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None; notifications remain opt-in and are not enabled yet.

**DB migration:** None; uses the existing `digests` store.

**Assumptions:** The dashboard panel is the first digest surface; digest history is represented by the local snapshot count until a dedicated history picker is added.

## T-RANK-1 — Adaptive local ranking signals

**Summary:** Added a local behavior-signal store and bounded affinity multiplier (0.5–1.5), with explainable “You often save this signal” / “You asked for less like this” reasons and More/Less like this card controls. Disabling affinity returns the base score exactly.

**Files touched:** `src/infra/storage/types.ts`, `src/infra/storage/db.ts`, `src/features/ranking/adaptive.ts`, `src/components/SignalShell.tsx`, `tests/adaptive-ranking.test.ts`.

**Tests added:** Saved/negative signal simulation, bounds, and disabled-mode exact-score behavior.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 22 files / 56 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None.

**DB migration:** Version 5 → 6; added `signals` store for local behavior events.

**Assumptions:** The current first slice computes affinity per article; source/topic aggregate decay and the Control Room global toggle remain follow-up work within the same ranking foundation.

## T-FT-1 — On-demand reader extraction

**Summary:** Added Mozilla Readability behind an explicit Reader mode card action, bounded extraction through the existing HTTP client, a 200 KB local content cap, reading-time calculation, and a v7 `articleContent` store. Extracted text is rendered as React text, never feed HTML.

**Files touched:** `package.json`, `pnpm-lock.yaml`, `src/infra/storage/types.ts`, `src/infra/storage/db.ts`, `src/features/reader/extract.ts`, `src/components/SignalShell.tsx`, `tests/reader.test.ts`.

**Tests added:** Readability extraction strips script/image markup and preserves safe text/reading time.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 23 files / 57 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** No new permission; extraction uses the exact source host access already granted.

**DB migration:** Version 6 → 7; added capped `articleContent` store.

**Assumptions:** Extraction is user-triggered only and failures are shown per article. Full side-panel reader history/search integration remains a follow-up to connect stored body text to T-SEARCH-1.

## T-AI-1 — Optional local AI foundation

**Summary:** Added feature detection for Chrome’s built-in Summarizer API and an Options status panel that remains informative when the API is unavailable. Summarization is user-triggered only; no API key, provider endpoint, background call, or remote AI permission was added.

**Files touched:** `src/features/ai/built-in.ts`, `src/components/SignalShell.tsx`, `tests/ai.test.ts`.

**Tests added:** No-API/no-key path reports unavailable and rejects without creating a network client.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 24 files / 58 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None. Official Chrome documentation checked: Summarizer is stable from Chrome 138, but availability is asynchronous and hardware/model dependent.

**DB migration:** None.

**Assumptions:** BYO-provider keys and remote summaries remain intentionally unimplemented until a provider/endpoint and explicit permission UX are specified; the previously exposed Gemini key must be revoked by the owner.

## T-SRC-1 — Source adapter architecture

**Summary:** Added the `SourceAdapter` contract and bounded `RssAdapter` implementation for URL matching, feed discovery, and normalized article fetches. The adapter uses the existing HTTP client and parser boundaries.

**Files touched:** `src/features/sources/adapters.ts`, `tests/source-adapters.test.ts`.

**Tests added:** RSS adapter fetches normalized articles through the injected bounded HTTP client.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 25 files / 59 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None.

**DB migration:** None.

**Open questions / follow-ups:** Official Reddit/YouTube/Bluesky/Mastodon/GitHub/Hacker News adapters remain separate source-specific tasks.

## T-TEST-1 — Reliable extension E2E foundation

**Summary:** Added a shared persistent MV3 launch helper using `--disable-extensions-except`, `--load-extension`, and Chromium’s `--headless=new`; refreshed dashboard labels and added E2E coverage for local triage plus source/topic filtering and search.

**Files touched:** `playwright.config.ts`, `tests/e2e/extension.spec.ts`.

**Tests added/changed:** Dashboard/options/side-panel load, article save/read/note/hide/undo, and scoped search/source/topic filter flow.

**Verification:** Unit suite passed (18 files / 46 tests); Playwright E2E could not launch the installed bundled Chromium in this environment (SIGABRT before page creation). The equivalent loaded-extension search smoke was verified with ego-browser.

**Permissions/manifest changes:** None.

**DB migration:** None.

**Open questions / follow-ups:** Re-run `corepack pnpm test:e2e` on a host with a working Chrome/Chromium installation; the test harness is configured for the required new headless mode.

## T-SEC-3 — Credential storage and safe exports

**Summary:** Kept the Notion credential in `chrome.storage.local`, made the warning explicit, excluded credentials from default JSON backups, and added an explicit opt-in credential-inclusive export plus a token-free Markdown archive for saved articles.

**Files touched:** `src/integrations/notion/credentials.ts`, `src/infra/storage/backup.ts`, `src/infra/storage/markdown.ts`, `src/components/SignalShell.tsx`, `tests/backup.test.ts`.

**Tests added:** Default JSON export omits the stored Notion token; explicit opt-in includes it; Markdown export includes only saved articles, titles, URLs, dates, tags, and notes.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 17 files / 43 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest changes:** None.

**DB migration:** None; credentials remain in `chrome.storage.local`.

**Assumptions:** Credential-inclusive JSON is intentionally not importable automatically; it is a deliberate, user-protected archive export. Markdown is the recommended token-free archive path.

**Open questions / follow-ups:** The previously exposed Gemini key must be revoked by the owner.

## T-SEC-2 — Content-security policy and feed sanitization audit

**Summary:** Added an explicit self-only Manifest V3 extension-page CSP and hardened feed URL normalization so only HTTP(S) article links survive parsing. Feed-derived titles and excerpts remain plain React text; no `dangerouslySetInnerHTML` or raw `innerHTML` path exists.

**Files touched:** `wxt.config.ts`, `src/adapters/feed.ts`, `tests/feed.test.ts`, `tests/manifest-security.test.ts`.

**Tests added:** Malicious RSS text with `<script>` / `<img onerror>` content remains metadata text, unsafe `javascript:` article URLs are dropped, and the source manifest configuration is checked for `script-src 'self'`, `object-src 'self'`, and no `unsafe-eval`.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 17 files / 41 tests, `build` passed, `secrets:check` passed. Built manifest contains `script-src 'self'; object-src 'self';`.

**Permissions/manifest changes:** CSP only; no new permissions.

**DB migration:** None.

**Assumptions:** Feed HTML is treated as untrusted input and displayed only as escaped text; rich HTML reader mode remains out of scope until T-FT-1 adds a dedicated sanitizer.

## T-SEC-1 — Secret hygiene

**Summary:** Added a repository/build secret scanner for exposed Gemini/Google-style credential patterns. The scanner covers source files and `.output`, excludes dependency/build-tool directories that are not project inputs, and exits non-zero on a detected credential.

**Files touched:** `scripts/check-secrets.mjs`, `scripts/check-secrets.d.mts`, `tests/secrets-check.test.ts`, `package.json`, `.github/workflows/ci.yml`.

**Tests added:** Clean-repository scan and generated fake credential detection. The fake credential is assembled at runtime so the test fixture itself does not trip the clean scan.

**Verification:** `typecheck` passed, `lint` passed, `test` passed with 16 files / 39 tests, `build` passed, `secrets:check` passed.

**Permissions/manifest:** None.

**DB migration:** None.

**Security finding:** No live key was found in repository files or `.output`. This workspace has no Git metadata/history available, so Git-history inspection could not be performed. The previously exposed Gemini key remains compromised and must be revoked by the owner.

## 2026-10-17 — Local developer-feed and source-preview slice

| Check | Result | Evidence |
|---|---|---|
| `corepack pnpm lint` | Passed | ESLint completed with no errors. |
| `corepack pnpm typecheck` | Passed | Strict TypeScript completed with no diagnostics. |
| `corepack pnpm test` | Passed | 15 test files / 37 tests passed, including publisher-page feed preview without storage writes. |
| `corepack pnpm build` | Passed | WXT produced `.output/chrome-mv3`; production bundle size 549.93 kB. |

### Coverage added

- Local For you ranking, Latest ordering, Saved filtering, synchronized search, and functional sidebar controls.
- Source preview fetches candidate pages without writing them to IndexedDB, resolves safe feed autodiscovery, and shows sample titles before confirmation.
- Live browser smoke confirmed the rebuilt dashboard renders stored articles and the new feed controls.

Playwright’s bundled headless Chromium aborted before page creation twice; this is an environment-level browser launch failure, while the live ego browser smoke remained successful.

## 2026-10-16 — Sprint 0 foundation

| Check | Result | Evidence |
|---|---|---|
| `corepack pnpm lint` | Passed | ESLint completed with no errors after excluding instruction/reference folders. |
| `corepack pnpm typecheck` | Passed | Strict TypeScript completed with no diagnostics. |
| `corepack pnpm test` | Passed | 1 test file / 1 test passed. |
| `corepack pnpm build` | Passed | WXT produced `.output/chrome-mv3` with newtab, popup, options, sidepanel, and background worker. |

### Coverage in this slice

- Dashboard renders an honest empty state until an approved source exists.
- Shared UI has named controls, visible focus styling, and reduced-motion fallback.
- MV3 alarm and command entrypoint compiles into the production bundle.

### Not yet verified

- Chrome unpacked browser smoke flow, because this slice has no source CRUD or ingestion yet.
- Feed parsing, IndexedDB persistence, permissions, offline queue, and Notion mock sync; these belong to later sprints.

## 2026-10-16 — Source policy and persistence slice

| Check | Result | Evidence |
|---|---|---|
| `corepack pnpm lint` | Passed | ESLint completed with no errors. |
| `corepack pnpm typecheck` | Passed | Strict TypeScript completed with no diagnostics. |
| `corepack pnpm test` | Passed | 3 test files / 11 tests passed. |
| `corepack pnpm build` | Passed | WXT produced the Chrome MV3 bundle with the new parser dependency installed. |

### Coverage added

- Public `http`/`https` source URLs accepted; credentials, unsafe schemes, localhost, and private IPv4 destinations rejected.
- Topic matching normalizes Unicode/punctuation and records explainable include/exclude reasons.
- Dexie schema persists sources, articles, article state, and settings.
- Article upserts are transactional and create unread state without overwriting existing reading state.
- HTML feed autodiscovery resolves safe relative RSS/Atom links and ignores unsafe links.
- RSS and Atom fixtures normalize titles, summaries, links, tracking parameters, dates, CDATA, and missing dates.

Latest test run: 5 test files / 18 tests passed.

## 2026-10-16 — HTTP ingestion safeguards

- Centralized feed fetch client enforces a 12-second default timeout and 1.5 MB response cap.
- Conditional `ETag` / `Last-Modified` requests and `304 Not Modified` responses are supported.
- `Retry-After`, HTTP failures, content-type failures, network failures, timeout failures, and oversized responses produce typed diagnostics.
- Full gate passed: `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `pnpm build`.

## 2026-10-16 — Ingestion service and scheduler slice

- Enabled sources now flow through fetch → parse → topic policy → transactional article/state persistence.
- Source health records successful fetch metadata and isolated errors without taking down other sources.
- Fetch runs persist per-source result summaries.
- MV3 background registers install/startup/hourly alarms and a manual `refresh` message handler.
- Latest test run: 6 test files / 20 tests passed.

## 2026-10-16 — Source setup UI

- Options now provides a local source-add form backed by the validated repository.
- Invalid schemes, credentials, private hosts, and blank names surface as accessible errors.
- Approved sources reload from IndexedDB and are listed in the settings surface.
- Full gate passed after the UI change: lint, typecheck, 20 tests, and MV3 build.

## 2026-10-16 — Permission boundary

- Manifest now declares only optional `http`/`https` host permissions.
- Source setup requests the exact origin pattern at deliberate add time and reports denial instead of pretending the source is active.
- Host pattern generation is unit tested.
- Latest test run: 7 test files / 21 tests passed; MV3 build passed.

## 2026-10-16 — Topic configuration and manual refresh

- Topics now persist in IndexedDB with include/exclude phrase lists.
- Configured topics are loaded by ingestion; strict mode is used when topics exist, source-only mode otherwise.
- Dashboard Refresh sends a real message to the MV3 worker and reports request status.
- Latest full gate: lint passed, typecheck passed, 7 test files / 21 tests passed, MV3 build passed.

## 2026-10-16 — Feed surface and local triage

- Dashboard reads persisted articles from IndexedDB and renders source, date honesty, excerpts, match reasons, and source links.
- Read/unread and save actions persist locally and survive dashboard reloads.
- State updates create a safe default row for legacy/imported articles without state.
- Full gate passed: lint, typecheck, 7 test files / 21 tests, and MV3 build.

## 2026-10-16 — Daily triage workflow

- Dashboard supports local search across titles, excerpts, and match explanations.
- Unread and saved filters are functional.
- Article notes can be added, edited, and persisted locally.
- Latest full gate remains green: lint, typecheck, 7 test files / 21 tests, and MV3 build.

## 2026-10-16 — Keyboard triage

- `/` focuses stored-signal search.
- `j` / `k` moves focus through visible article titles.
- Article read/save controls expose article-specific accessible names.
- Full gate passed after keyboard changes.

## 2026-10-16 — Backup and restore

- Added schema-versioned JSON export for local SIGNAL data.
- Added non-destructive import merge that preserves existing local records and state.
- Added Options UI controls for export/import with status feedback.
- Backup validation and merge behavior are covered by tests.
- Latest full gate: lint, typecheck, 8 test files / 23 tests, and MV3 build passed.

## 2026-10-16 — OPML portability

- Added OPML export for approved RSS sources.
- Added OPML import with safe URL validation and relative-site fallback.
- XML escaping and unsafe subscription rejection are covered by tests.
- Latest test run: 9 test files / 25 tests passed; MV3 build passed.

## 2026-10-16 — Retention safety

- Added retention cleanup for old cache items.
- Saved items, notes, and active reading state are protected from cleanup.
- Cleanup runs after configured ingestion with a 30-day fallback.
- Latest test run: 10 test files / 26 tests passed; MV3 build passed.

## 2026-10-16 — Cross-source deduplication

- Canonical URL matches now merge article provenance instead of creating duplicate cards.
- Existing article state is preserved while source attribution becomes a set union.
- Deduplication is covered by storage tests.

## 2026-10-16 — CI reproducibility

- Added GitHub Actions verification for frozen dependency install, lint, typecheck, tests, and MV3 build.
- CI uses no credentials, analytics, external APIs, or deployment steps.

## 2026-10-16 — Notion outbox boundary

- Added a local durable outbox for optional Notion saves.
- Duplicate save requests share a stable idempotency key.
- Failed saves use bounded exponential backoff and update local sync state.
- The client is injected, so tests use a mock and no real Notion workspace is touched.
- Latest test run: 11 test files / 28 tests passed; MV3 build passed.

## 2026-10-16 — Browser smoke and release evidence

- `corepack pnpm test:e2e` passed: 1 Chromium test loaded the unpacked MV3 dashboard and Options page.
- Added a deterministic mock RSS server fixture and secret-free CI workflow.
- Added `RELEASE_CHECKLIST.md` and `docs/BLOCKERS.md` with verified commands and honest limitations.
- Rank tests cover bounded explainable scoring and missing-date behavior.

## 2026-10-16 — Digest snapshot

- Added deterministic daily digest snapshots from ranked local articles.
- Snapshots are persisted by local date and never require notifications or network access.
- Latest release gate: 13 Vitest files / 31 tests plus 1 Chromium smoke test passed.

## 2026-10-16 — Foundation closeout and migration verification

- Tailwind/PostCSS toolchain and configuration are now source-controlled.
- Dexie schema version 2 adds the indexed article score field without destructive migration.
- Latest full gate: lint passed, typecheck passed, 14 Vitest files / 32 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Notion setup boundary and security audit

- Added local-only Notion credential config helpers with warning and disconnect behavior.
- Added an injected Notion metadata client; real API writes remain opt-in.
- Security search found no `dangerouslySetInnerHTML`, embedded service-role credentials, unconditional host permissions, or credential logging.
- Optional host permission patterns are declared only under `optional_host_permissions` and requested per source.
- Latest full gate: 15 Vitest files / 33 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Notion setup UI closeout

- Options now exposes the explicit Notion token/database setup, warning, save, and disconnect flow.
- Real Notion writes remain disconnected until the user deliberately configures and triggers them.
- Final local gate: lint passed, typecheck passed, 15 Vitest files / 33 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Popup save workflow

- Popup reads the active tab only after deliberate user action and saves a local article/state record with an optional note.
- Manifest adds `activeTab`; it does not request broad browsing-history access.
- Latest full gate remains green: 15 Vitest files / 33 tests, MV3 build, and Chromium smoke test passed.

## 2026-10-16 — Refresh-to-feed usability

- Dashboard refresh now reloads persisted article data when the background refresh completes, so newly fetched items appear without a manual page reload.
- Final full gate: lint passed, strict typecheck passed, 15 Vitest files / 33 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Source diagnostics and triage hardening

- Added source enable/disable/remove controls with health labels and permission revocation.
- Added hide/undo article triage, compact side-panel rendering, and Notion archive queue status/retry actions.
- Regression coverage now includes source lifecycle and reversible hidden state.
- Final gate: lint passed, strict typecheck passed, 15 Vitest files / 35 tests passed, MV3 build passed, and the Chromium smoke test passed across dashboard, Options, and side panel surfaces.

## 2026-10-16 — Configurable feed behavior

- Added persisted topic matching mode, refresh interval, and retention controls in Options.
- Background install/startup scheduling now reads the configured refresh interval with a safe minimum.
- Final gate: lint passed, strict typecheck passed, 15 Vitest files / 35 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Live dashboard diagnostics

- Replaced placeholder sidebar and insight-rail values with live local unread, saved, source, topic, and stored-story counts.
- Final gate: lint passed, strict typecheck passed, 15 Vitest files / 35 tests passed, MV3 build passed, and 1 Chromium smoke test passed.

## 2026-10-16 — Functional browser workflow

- Added a production MV3 browser test that seeds local IndexedDB and exercises save, mark read, add note, hide, and undo hide.
- Final browser gate: 2 Chromium tests passed; the full unit gate remains 15 Vitest files / 35 tests with lint and typecheck passing.

## 2026-10-16 — First-run navigation repair

- Empty-dashboard setup buttons and the header Settings action now open the extension Options page.
- Final gate after the repair: lint passed, strict typecheck passed, 15 Vitest files / 35 tests passed, MV3 build passed, and 2 Chromium tests passed.

## 2026-10-16 — Supplied source pack and autodiscovery

- Added all supplied URLs as a local default source pack, initially disabled until the user grants site permissions together.
- Website pages now pass through bounded HTML handling and RSS/Atom autodiscovery before ingestion.
- Google Drive is represented as a manual reference source and is excluded from feed ingestion.
- Final gate: lint passed, strict typecheck passed, 15 Vitest files / 36 tests passed, MV3 build passed, and 2 Chromium tests passed.

## 2026-10-16 — Refresh runtime repair

- Background refresh now reads and filters all source records explicitly, then isolates per-source failures so one inaccessible publisher cannot abort the complete run.
- Refresh runs now persist source-level error diagnostics for troubleshooting instead of silently producing an empty run.

## 2026-10-16 — HTML publisher-page parser repair

- HTML pages are now sent to feed autodiscovery before XML parsing, preventing malformed-page parser crashes such as `Maximum nested tags exceeded`.
- Malformed individual feed documents are treated as source-level failures and no longer crash the background worker.

## 2026-10-16 — Refresh responsiveness

- Refresh now processes sources in bounded batches of four instead of serially waiting on every publisher.
- The dashboard returns immediately, polls local storage while the worker runs, and reports completion or failure without appearing frozen.

## 2026-10-16 — MV3 worker autodiscovery repair

- Replaced the DOM-only feed-link discovery path with a worker-safe parser fallback; MV3 service workers no longer fail with `DOMParser is not defined`.

## 2026-10-16 — Real source-pack browser verification

- Reloaded the unpacked extension, enabled the supplied source pack, and completed a real multi-source refresh in Chromium.
- Verified 108 unread local articles appeared in the dashboard; source-level failures are now isolated and visible rather than crashing the worker.
- Article cards now display source names instead of internal source IDs.
