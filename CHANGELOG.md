# Changelog

## Read-later reminders + weekly recap — 2026-11-28

- Saving an article schedules a reminder 3 days out; due, unread saves appear in a "Read later" rail panel with Open, Snooze 3d and Done. Un-saving cancels; re-saving does not postpone.
- Background nudges (`notifications` permission): at most one reminder notification per day and a Monday recap notification, both switchable off via the "Nudges" toggle. Clicking a reminder opens `newtab.html?filter=saved`.
- "This week" recap panel: 7-day activity chart, reading streak, read/opened/saved totals with week-over-week deltas, top interests and sources, and the oldest waiting save.
- Dexie v12 adds a per-day `activity` counter (fed by behavior signals) so recap numbers are exact, not inferred.

## Taste model — personalized For You — 2026-11-28

- Added a local interest model (`features/ranking/taste.ts`): opens, reads, saves, hides and more/less-like-this become weighted votes for an article's topics, concept tags, source and repeated title keywords, so preferences carry over to unseen articles.
- Votes decay with a 21-day half-life and squash into bounded strengths; boosts are capped (+80/−50) and every boost is explained on the card ("Because you like Shopify").
- Every 7th For You slot is reserved for a strong article outside known interests to avoid a filter bubble.
- Added the "Your taste" rail panel: learned interests with strength bars, pin/mute per interest, add-an-interest, on/off toggle and non-destructive reset.
- Opening an article now records an `opened` signal. The old per-article `adaptiveScore` was never wired into the feed; the new model is.
- Backups now include behavior signals and taste settings (optional fields; older backups still import). Dexie v11 adds `tasteSettings`.

## Capture anywhere — 2026-11-28

- Added extension icons (16/32/48/128) rendered from `src/public/icon/icon.svg` via `pnpm icons`.
- Added right-click capture: save page, save link, save a text highlight (appended as a quote to the note), and search a selection in MORPHIOSE.
- Added `Alt+Shift+S` to save the current tab instantly, with a ✓/! badge confirmation.
- Added address-bar search: type `mo` + space to get live matches from the local library.
- Added `newtab.html?q=` deep links that pre-fill dashboard search.
- Fixed: popup-saved pages were not indexed for search and could duplicate feed articles; all capture paths now share `features/capture` (canonical URL merge + indexing).
- Added `pnpm package` → installable build in `./extension`.

## UI/UX redesign — 2026-10-17

- Rebalanced the dashboard into a feed-first reader layout with a denser content canvas.
- Reduced hero typography and search-panel dominance while improving digest readability.
- Added calmer navigation, compact article actions, atmospheric depth, and responsive behavior with reduced-motion support.
- Added a virtualized bento feed with responsive card rows, source/resource labels, topic chips, and safe RSS image media.

## Security follow-up — 2026-10-17

- Revoked the previously exposed Google AI Studio key in the owner’s account.
- Added an empty-by-default local Gemini credential field; keys stay in Chrome local storage and out of backups, source, and logs.
- Added credential storage validation and regression tests.
- Added an explicit Gemini connection test and on-demand article-card summaries through the bounded HTTP client.

## T-PARSE-1 / T-TEST-1 — 2026-10-17

- Verified worker-safe `fast-xml-parser` parsing with DOM-free RSS/Atom fixtures.
- Added relative feed-link resolution using the source feed URL.
- Hardened extension E2E setup with persistent MV3 loading and Chromium’s new headless mode.
- Added E2E coverage for local triage, search, and source/topic filters.

## T-UI-1 — 2026-10-17

- Added variable-height article windowing with `@tanstack/react-virtual`.
- Preserved local infinite loading, overscan, keyboard focus targets, and bounded refresh behavior.

## T-SEARCH-1 — 2026-10-17

- Added persistent MiniSearch indexing for titles, excerpts, topics, reasons, and scope IDs.
- Added prefix/fuzzy local search with source/topic filtering and corruption rebuilds.
- Added Dexie v3 migration for the search index without changing article state.

## T-LANG-1 — 2026-10-17

- Added Arabic-aware normalization and conservative English stemming shared by topics and search.
- Added optional topic synonyms and Control Room input support.
- Added Dexie v4 migration compatibility for topic records.

## T-DEDUP-1 — 2026-10-17

- Added 72-hour near-duplicate title clustering with explainable threshold tests.
- Collapsed duplicate stories to a source-priority primary while preserving member states.
- Added “Also covered by” provenance and cluster-read behavior to the dashboard.

## T-STORE-1 — 2026-10-17

- Added local storage usage visibility to Matrix Pulse.
- Added `unlimitedStorage` and ordered retention protections for saved, noted, reading, and hidden stories.

## T-DIGEST-1 — 2026-10-17

- Added idempotent daily digest snapshots with cluster/source diversity.
- Added a local Today digest panel to the dashboard.

## T-RANK-1 — 2026-10-17

- Added local behavior signals and bounded adaptive affinity scoring.
- Added explainable More/Less like this controls to article cards.

## T-FT-1 — 2026-10-17

- Added explicit Mozilla Readability reader extraction with bounded local storage.
- Added per-article Reader mode action and reading-time display.

## T-AI-1 — 2026-10-17

- Added safe Chrome Summarizer availability detection and an opt-in local AI status surface.
- Kept AI disabled by default with no credentials or remote AI permissions.

## T-SRC-1 — 2026-10-17

- Added a bounded `SourceAdapter` contract and RSS/Atom adapter.
- Kept discovery, fetching, parsing, and conditional HTTP behavior behind existing boundaries.

## T-SEC-3 — 2026-10-17

- Made the local credential warning explicit: credentials are visible to the device owner and privileged software.
- Kept Notion credentials in `chrome.storage.local` and excluded them from default JSON backups.
- Added an explicit opt-in credential-inclusive export and token-free Markdown export for saved articles.

## T-SEC-2 — 2026-10-17

- Added a self-only extension-page CSP: `script-src 'self'; object-src 'self';`.
- Hardened feed parsing to drop non-HTTP(S) article links.
- Added malicious-feed regression coverage for inert script/image text and unsafe URLs.

## T-SEC-1 — 2026-10-17

- Added `pnpm secrets:check` to scan project and build files for common exposed Gemini/Google credential patterns.
- Added regression tests for clean scans and generated fake-key detection.
- Added the secret check to CI before lint, typecheck, tests, and build.

## MORPHIOSE visual identity — 2026-10-17

- Renamed the user-facing extension to MORPHIOSE with a matrix-intelligence identity.
- Rebuilt the visual system with graphite surfaces, acid-green focus states, violet interference, grid depth, scanline atmosphere, cinematic card entrance, and reduced-motion safeguards.
- Reworked dashboard language across navigation, sync, archive, nodes, matrix pulse, popup capture, and empty/error states.
- Added local infinite scrolling with IntersectionObserver batches, bounded background refresh at the queue edge, topic chips resolved from stored rules, scroll progress, and staggered card reveals.
- Added feed filtering by approved website/node and configured topic/tag; search terms now run inside the selected filter scope.
- Added the Search Chamber: a scoped public-web search that builds `site:` queries from enabled approved nodes and opens results in a new tab.
- Reworked the dashboard search hierarchy with a dedicated web-search surface, matrix controls, responsive layouts, and visual depth treatment.

## 0.1.0 — 2026-10-16

- Initialized WXT/React/TypeScript MV3 foundation.
- Added responsive dashboard, popup, side panel, and options shells.
- Added shared accessible UI primitives, design tokens, reduced-motion fallback, background alarm/command wiring, and a baseline UI test.
- Added source URL safety validation, explainable topic matching, and Dexie-backed local source/article persistence.
- Added RSS/Atom autodiscovery and normalization with tracking-URL cleanup and missing-date handling.
- Added centralized bounded feed HTTP fetching with conditional requests and typed failure diagnostics.
- Wired the first ingestion service and MV3 refresh scheduler: approved sources are fetched, topic-filtered, stored, and health-tracked.
- Added a working Options source setup form with persisted approved-source listing and accessible validation errors.
- Added explicit per-origin optional host permission requests and revoke-ready permission helpers.
- Added persisted topic configuration and a real dashboard-to-worker manual refresh action.
- Added persisted article feed rendering with explainable match reasons and read/save triage actions.
- Added dashboard search, unread/saved filters, and persistent article notes.
- Added keyboard-first `/` search and `j/k` article navigation.
- Added versioned local JSON backup export/import with non-destructive merge and Options controls.
- Added safe OPML import/export for approved feed subscriptions.
- Added retention cleanup that protects saved, noted, and actively reading articles.
- Added canonical-URL deduplication with merged approved-source provenance.
- Added secret-free CI verification for install, lint, typecheck, tests, and MV3 build.
- Added optional Notion save outbox with idempotency, retries, and injected mockable client boundary.
- Added persisted deterministic daily digest snapshots from ranked local articles.
- Added Tailwind/PostCSS configuration and a non-destructive Dexie score-index migration.
- Added local-only Notion credential boundary and mockable metadata client with explicit opt-in semantics.
- Added Notion Options setup, warning, save, and disconnect controls.
- Added activeTab-scoped popup save-current-page workflow with optional local note.
- Dashboard refresh now reloads persisted feed data after the background worker completes, keeping the visible feed in sync with manual refresh.
- Added source health diagnostics with enable/disable/remove controls and permission revocation.
- Added hide/undo article triage and a compact side-panel workflow.
- Added Notion archive queue actions with pending/synced/failed status and retry messaging.
- Added persisted strict/source-only topic mode, refresh interval, and retention settings; the background alarm now uses the configured interval.
- Replaced dashboard placeholder counts with live local unread, saved, source, topic, and stored-story counts.
- Added production-browser coverage for persisted article save, read, note, hide, and undo interactions.
- Fixed first-run navigation: empty-dashboard setup actions and the Settings control now open the Options page.
- Added the supplied default source pack with one-click permission/enable flow.
- Website URLs now attempt bounded RSS/Atom autodiscovery; the supplied Google Drive folder is retained as a manual reference source.
- Hardened background refresh so source selection is explicit and individual publisher failures are recorded without aborting the whole run.
- Fixed HTML publisher pages being parsed as XML and crashing refresh with `Maximum nested tags exceeded`.
- Made multi-source refresh responsive with bounded parallel batches and non-blocking dashboard status updates.
- Fixed RSS/Atom autodiscovery in MV3 service workers where `DOMParser` is unavailable.
- Verified the supplied source pack end-to-end in Chromium: multi-source refresh produced 108 local articles; cards now show source names.
- Added an independent daily.dev-style local feed slice: ranked For you, chronological Latest, Saved, synchronized search, working sidebar navigation, and live date display.
- Added source onboarding preview: publisher pages can be checked for RSS/Atom autodiscovery and sample entries before a feed is followed.
