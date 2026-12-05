# Changelog

## Unreleased — 2026-12-05

**Always-fresh sync (extension and Android)**
- Extension pages refresh in place when a background sync finishes (they previously needed a reload); a *N new signals* pill appears when you are scrolled down. Opportunities updates live too.
- One 5-minute "anything due?" tick replaces the fixed-period alarms, plus a catch-up shortly after browser start and a sync whenever a MORPHIOSE tab opens or becomes visible. Android also syncs jobs on the same cadence and re-syncs when the connection returns.
- New *Every 30 minutes* option; jobs follow at half the news rate (at least every 2 h). Shared logic in `features/sync-settings.ts`.
- News ingestion: per-source polling every 30 min – 6 h (12 h if quiet), exponential backoff for failing sources (`Source.failureCount`, honours Retry-After), a catch-up window after outages (up to 14 days), undated posts from feeds without dates kept, small future-date clock skew accepted, 6 sources fetched in parallel with one request per host (`core/pool.ts`).
- Jobs: adaptive per-source schedule (90 min for Reddit/marketplaces, 3 h for boards, slowing to 8 h when quiet), parallel fetches, the jobs table read once per refresh instead of once per source, bulk writes, and pruning of untouched listings that are 45+ days old or gone from their board for 10 days (`Job.lastSeenAt`).

**Control room**
- Extension settings are real tabs (Sync & health, Sources & topics, Discover, Preferences, Data & privacy) with keyboard navigation and deep links; Android uses Sync, Sources, Feed, App and Data tabs.
- New *Sync & health* panel on both: last/next sync, healthy and due sources, last-24h arrivals, resync buttons, the schedule, and every failing source with its error and retry time (`features/sync-status.ts`).
- New *Storage & cache* panel on both: storage used, breakdown by kind, free up space, clear reader cache / sync history, rebuild search index, free memory.

**Search**
- Relevance-ranked results (title ×3, tags/topics ×2, excerpt, body) over the whole library, not just loaded pages; AND-then-OR matching, fuzzy only for longer words. Index v3 rebuilds once.
- Topic-aware: a query naming one of your topics also matches its synonyms and include phrases. Matching topics, sources and tags appear as one-tap filter chips (`features/search/facets.ts`).
- Fixed: expired articles were never removed from the index; concurrent syncs could overwrite each other's index writes (one shared in-memory index, coalesced saves, flushed once per sync).

**Recommendation engine**
- Fixed: diversification re-sorted the "exploring beyond your usual interests" picks out of their every-7th slots.
- Feature extraction memoized (bounded LRU); diversification stops scanning once nothing further can win (same result). For you over 2,500 articles: 85 → ~20 ms; diversify alone 75 → ~8 ms.

**Performance & memory**
- Lazy loading: feed parser, search engine, Notion clipper, backup/export, Gemini and settings-only panels load on demand (new-tab JS 601 → 472 KB).
- Card decorations (tags, topic matches) memoized across reloads (`features/feed-decorate.ts`).
- Daily cache housekeeping (`infra/storage/housekeeping.ts`); retention now also removes reader copies, signals and search entries of expired articles and spares offline downloads.
- In-memory caches released after a few minutes in the background (`features/memory.ts`).
- Android infinite scroll: off-screen cards skip rendering (`content-visibility`), the next page is read ahead, images decode asynchronously.
- Search over 10,000 articles: 4.5 s → 0.6 s in the perf test.

## Unreleased — 2026-12-01

**Feed algorithm** (`features/ranking/foryou.ts`, shared by Android and the extension)
- **Fixed: frozen recency.** Recency was baked into the score at ingestion, so a story fetched while fresh kept ~40 points forever. `liveArticleScore` (core/rank) recomputes it at view time (`Article.scoredAt` records when the score was computed).
- **Fixed: re-syncs reset `fetchedAt`.** Every hourly sync overwrote it for articles still listed in their feed; `upsertArticle` now keeps the first-seen time ("new since last visit" relies on it).
- **For you v2** — live score + coverage (*Covered by N of your sources*, up to +12) − already read (−30) / opened (−8) − fatigue for cards shown in 3+ sessions but never opened (−6 each, max −24), then the interest boost fading to 40% over two weeks, then diversity. Ranks against a snapshot taken at load, so marking a card read never makes the list jump.
- **Topic diversity** (`diversifyArticles` `tagPenalty`, opt-in): a run of the same lead topic is broken up.
- **Reading time is a taste signal**: the reader records dwell on the existing "opened" signal (1× → 2.5×); the reader no longer double-counts the open.
- **Concepts the model could not learn**: n8n (below the 4-letter keyword minimum), Zapier & Make, No-code, Claude, ChatGPT, Shopify themes, DTC brands.
- **Trending in your sources** (`features/ranking/trending.ts`): tags several different sources picked up in the last day, far above their weekly baseline (Poisson-style burst score; synonyms merged; backfills dated by publish time). Shown as chips on For you / Latest; tap to filter.

**Opportunities algorithm** (`core/opportunity-intel.ts`)
- Freshness by engagement type: freelance gigs get +14 in the first hours ("early proposals stand out") and −20 once likely awarded; full-time keeps the gentler curve.
- Learns from opening details (0.4) and clicking through to listings (1.2), and from title keywords once they appear on 2+ jobs. The ranking uses a load-time snapshot, so opening a job never reshuffles the list.
- Recruitment-fraud flags: requests for bank/ID details, the cheque / "approved vendor" equipment scam, personal-email recruiters — with a negation guard ("we will never ask for…"). `MATCHING_VERSION` 5 re-scores stored jobs once.
- Job scoring is ~11× faster (2.9 → 0.25 ms per listing): text is normalized once per job instead of once per phrase checked, phrases are cached, and the one-time re-score writes in bulk. Guarded by `tests/perf/jobs.perf.test.ts`.

**Lighter syncing (both apps)**
- Re-syncs skip articles that did not change (no rewrite, re-cluster or re-index): an unchanged re-sync of 320 articles went from 376 ms to 38 ms. Guarded by `tests/perf/resync.perf.test.ts`.
- Adaptive per-source polling (`Source.nextFetchAt`, `nextFetchDelay`): each source is checked about every half of its usual posting gap (1–12 h; daily if quiet for two weeks). Manual resync checks everything.
- Extension: browser start no longer forces a full jobs refresh a minute later; the dashboard's scroll bar no longer re-renders the page.
- Android: Auto-sync setting (every 1 / 3 / 6 hours, or manual only); automatic syncs pause below 20% battery when not charging.
- Opportunities show "Posted 25 min ago / 2 hours ago / yesterday" (day precision for date-only listings, "Found …" for undated ones); listings under 6 hours old are highlighted.

**Extension parity with the Android app**
- Feed: trending in your sources, "synced … ago", new-since-last-visit (NEW badge + count), mark all read with undo, read/opened articles sink in For you (snapshot taken on load and after syncs, so cards never jump).
- Reader window records reading time as a taste signal.
- Opportunities: Pipeline panel (follow-ups due/overdue, by stage), automatic follow-up a week after "applied", learning from opened details and click-throughs, fresh listings highlighted.
- Background: Auto-sync setting shared with the app (every 1 / 3 / 6 hours or manual; default hourly, previously daily) and desktop notifications for due follow-ups (each announced once).
- Shared modules: `features/sync-settings.ts`, `features/opportunities/pipeline.ts`.

**Android app**
- Fixed: the reader closed by itself 2–3 s after opening (a background sync reloaded the list and the open article left it).
- Offline reading: download articles with images (parallel, retried, resized to phone size, trackers skipped), Offline tab with storage use, refresh/remove per article, clear read, remove all, auto-download saved on Wi-Fi, 300 MB cap that only evicts read copies; resume where you left off and "min left" in the reader.
- Hourly feed auto-update with a "new signals" pill instead of re-sorting mid-scroll; offline banner.
- Feed: synced-ago label, new-since-last-visit markers, day headings in Latest, mark all read with undo, compact layout, read-progress and offline markers on cards, debounced search with a clear button, per-filter empty states.
- Jobs: Pipeline view (follow-ups due/overdue, by stage); marking a job applied sets a follow-up a week later; follow-up notifications.
- Performance: feed cards no longer re-render on every pull-to-refresh frame; no live blur on scrolling cards and paused background animation while scrolling; Readability and the feed parser load on demand (startup chunk 243 KB → 44 KB); offline list reads a light index table (Dexie v14 `offlineMeta`).

## 1.1.0 — Reader window, Notion web clipper, Medium via Freedium — 2026-11-28

- **Reader pop-up window** (Chrome, `entrypoints/reader`): Reader mode opens a dedicated window with the full article — headings, images, links, lists and code — text size, dark/sepia/light themes, wide column, save, re-extract, and auto-mark-read at the end. Missing site access is offered as a one-click *Allow access* instead of an error. Android renders the same rich article in the article sheet.
- **Notion web clipper** (`integrations/notion/api.ts`, `blocks.ts`; modelled on sameerbajaj/notion-web-clipper): database picker via Notion search, *create a MORPHIOSE Reading Hub database*, schema-aware properties (title, URL, tags, dates, summary, author, site, status, cover — matched to your own column names), and the **whole** article as Notion blocks, appended in batches of 100 (no 85-block cut-off), with highlight and note callouts. Clip from the reader, the toolbar popup (captures the page as rendered, including logged-in pages), the right-click menu (*Clip page to Notion*, *Open in MORPHIOSE reader*), or Archive — which now extracts the article first so Notion gets the full text. Android gets the same picker and full-content archive.
- **Connecting Notion** (both apps): paste the integration secret (field or **Paste** button) and it connects by itself — validated with `GET /v1/users/me`, showing *Connected to <workspace>* — then lists shared databases with **Use** / **In use**, and **Create & use this database** with a page and name picker. An optional database link selects that database directly; a link pasted into the secret field is recognised and explained. Saved connections list their databases on open; **Disconnect** clears the secret. Android fix: the secret field was `type=password`, where Samsung's keyboard does not paste, so the connect button stayed disabled — it is now a masked text field with show/hide.
- **Medium via Freedium** (`features/reader/extract.ts`): Medium stories — medium.com, its subdomains, and custom-domain publications detected from their markup — are read through Freedium (`freedium-mirror.cfd`, then `freedium.cfd`), with tracking parameters stripped and a fallback to the original page. Toggle and editable address in settings; a *Read via Freedium* button appears when a story is cut off.
- **Security**: all article HTML passes an allowlist sanitizer (`features/reader/sanitize.ts`) before it is rendered or converted — no scripts, event handlers, frames, forms or non-http(s) links.
- Tests: Notion clipper (schema mapping, block conversion, 2,000-char splitting, >100-block batching, error hints), Freedium routing and fallbacks, sanitizer, reader-window e2e in Chromium, and a live reader check (`LIVE_NET=1`): a Medium story read in full through Freedium (62 blocks) and a regular blog post.

## 1.0.0 — Android app, e-commerce & marketing digest library — 2026-11-28

**Android app** (`mobile/`, Capacitor 8): a mobile-first build of every extension feature — Feed, Pulse (recap, read-later, taste), Jobs, Product Hunting, Capture and Control room — with a cinematic "Signal Glass" UI. Installable APK in `releases/`.

- Native HTTP for every source (no CORS), with http→https redirects followed; `chrome.*` shim over Capacitor Preferences; Share → MORPHIOSE capture with highlights; OS-scheduled read-later and Monday-recap notifications; offscreen WebView renderer and *Verify* for Product Hunting stores; Android share-sheet exports.
- Resilient sync: sources cut off by Android (Battery Saver / app in background) are retried automatically on return; startup repair of stored articles.
- Device-tested fixes: edge-to-edge safe areas, opaque sticky headers, Latin digits regardless of phone locale, no horizontal overflow.

**Digest library** (`features/sources/digest-sources.ts`): ~110 new sources across seven areas — Shopify, e-commerce & DTC, media buying & performance, marketing engineering & MarTech, Claude & AI, n8n & automation, freelancing & agency — including 20 Substack newsletters (picked from Substack's own topic search), Medium tags and publications, DEV tags, and the user's requested sources (joshpocock.com/blog, medium.com/n8n-io, medium.com/tag/n8n, dev.to/t/n8n). Library: 345 sources, 142 with verified live feeds.

- **Feed audit** (`tests/live/feed-audit.live.test.ts`, `LIVE_NET=1`): resolves every library URL through the app's own discovery and parser and regenerates `feed-audit.ts`; website-only entries stay off.
- **Platform feed conventions** (`platformFeedUrl`): Substack, Medium, DEV, Reddit and GitHub pages resolve to their feeds automatically; `/rss.xml` and `/index.xml` added to conventional paths.
- **Page sources** (`page-list.ts`, source type `page`): blogs without any feed (Josh Pocock, Anthropic News) are read from their index page — titles from headings, dates from `<time>` or written dates, summaries and thumbnails.
- **First-sync backfill**: a source's first successful sync looks back 14 days (then 48 hours), so weekly newsletters appear immediately.
- **Feed parsing**: CDATA titles no longer render as "[object Object]"; HTML descriptions become plain text; entities are decoded; inline images are used when a feed has no media tag.
- **Digest topics** preset (Control room → Topics) for the seven areas.

## Product Hunting: China sourcing radar — 2026-11-28

New **Product Hunting** workspace (header switcher + sidebar) that searches 11 Chinese wholesale stores and ranks winning-product candidates with a deterministic, explainable algorithm. No AI.

- **Stores** (`features/radar/sources.ts`): Made-in-China, Yiwugo, 17zwd over direct HTTP (verified against live pages); Alibaba, DHgate, Chinagoods, Go2 rendered in a minimized browser window with the user's own session (plain HTTP gets captcha / 403 / empty SPA shells); VVIC, Yicaibao, Makepolo, 53shop searched through the site's own search box. Per-store health, captcha detection ("pass its check, then rescan"), GB2312 decoding.
- **Extraction** (`extract.ts`, `parse.ts`): layout-agnostic product-grid detection (repeated photo + link + single-price blocks), English/Chinese parsers for price ranges (US$/CN¥/元), MOQ (ignores 88888888-style placeholders), units sold (万/k), rating, reviews, supplier years, verified/sample/dropship flags.
- **Bilingual lexicon** (`lexicon.ts`): ~125 product concepts that translate English keywords to Chinese for zh-only stores, match the same product across languages, and carry weight class, appeal traits and shipping/compliance risks. Brand/IP detection.
- **Clustering** (`cluster.ts`): oldest-first leader clustering by product type, IDF-weighted token similarity, concept-only matching across languages, price-ratio guard; stable ids so Watch/Test/Dismiss survive rescans.
- **Score** (`score.ts`): 0–100 = weighted demand, margin after freight + fees + ad cost, cross-store validation, momentum between scans, MOQ/dropship access, product appeal, competition room, supplier quality, × risk penalties. Every factor shows its detail and whether it is measured or estimated; confidence gates the "Winning" tier.
- **History**: listings merge across scans (bounded history of sales, price, rank); first-scan listings are baseline so momentum only counts genuinely new sellers and rising sales/rank.
- Optional `scripting` permission, requested together with store origins only when a rendered store is scanned. CSV export, editable economics (CNY rate, retail band, budget, max MOQ).

## Opportunities: remote & freelance radar — 2026-11-28

Live result (real network, 2026-11-28): the new "Remote & freelance pack" fetched 12 of 13 sources and stored 422 jobs; the Radar showed 51 roles open to an Egypt-based candidate, 44 of them freelance projects.

- **Radar · Remote & Freelance** tab (default): remote roles + freelance/contract work across all regions, ranked.
- **Remote eligibility** (`core/opportunity-intel.ts`): "Remote, US only", "[EU]", "US Remote", "must be authorized to work in the US", "Oceania only", timezone windows (GMT+2 ± 3h) and structured Himalayas restrictions. Roles you can't take are hidden by default ("Only roles I can take" toggle) and never score as remote fits.
- **Pay parsing**: hourly / project budget / annual / k-ranges in USD, EUR, GBP, INR, EGP, AED, SAR, AUD, CAD; funding/revenue figures ignored. Budgets compared in USD ("Tiny budget", "Solid project budget"); pay sort uses annualized USD.
- **Red flags**: pay-to-apply, Telegram/WhatsApp-only contact, commission-only, unpaid, MLM/trading schemes — penalized and shown as a warning.
- **Profile relevance gate**: the role *title* must be on-profile; generic "software engineer" no longer counts as frontend; backend/QA/off-stack and non-engineering roles no longer reach the top.
- **Learning from your pipeline**: saved/applied/interview/offer pull similar jobs up, ignored pushes them down (decays over 45 days), with reasons on the card. Freshness boost/decay. Uncapped ranking so budget and freshness still separate 100% skill fits.
- **New sources (all verified live)**: Himalayas (location + timezone data), Working Nomads, WWR all-jobs + front-end (WWR region/type fields now parsed), Freelancer.com skill feeds (Shopify, Meta ads, Google Ads, React, AI), Mostaql (Arabic freelance market), Reddit hiring boards (combined). One-click "Remote & freelance pack".
- **Arabic matching**: Arabic track/skill terms (شوبيفاي، سلة، إعلانات ممولة، مسوق إلكتروني، تطوير تطبيق…) and alef/taa-marbuta folding.
- **Fixed**: Reddit "[For Hire]" self-promotion was counted as jobs; Remotive `software-dev` slug was invalid (API returned a default list); Remotive now ignores categories, so one feed replaces three in the pack; HTML entities in feed titles; "0d ago" → "Today"; badge counts only eligible, unflagged matches.
- Live evaluation harnesses: `LIVE_DIR=… pnpm vitest run tests/live` (offline snapshot) and `LIVE_NET=1 …` (real network).

## Performance pass + QA — 2026-11-28

Measured with 2,000 stored articles (`tests/perf`, now a regression guard with budgets):

| Path | Before | After |
|---|---|---|
| Sync 10 sources × 50 items | 15,531 ms | ~2,400 ms |
| Build taste profile | 1,336 ms | ~20 ms |
| Weekly recap | 337 ms | ~22 ms |
| Personalize + diversify feed | 677 ms | ~85 ms |

- Search: batch indexing (one index load + one serialization per source instead of per article); deserialized index is now cached.
- Clustering: batch pass loads the 72h window and source priorities once per sync.
- `normalizeText` memoized; concept aliases precomputed into a lookup map; cheap `conceptTags` path for the interest model and recap.
- Diversification rewritten from O(n³) to O(n²) with identical output (randomized equivalence test).
- Feed ordering memoized; scroll progress throttled with requestAnimationFrame (scrolling no longer re-ranks the feed).
- Taste profile shared between feed and panel; recap streak uses one bulk read.
- Popup has its own entry (loads ~293 KB instead of the 573 KB dashboard bundle); Opportunities is lazy-loaded.
- Fixed: "More actions" menu stayed open and covered the note editor's Save button.
- Fixed: "opportunityies" pluralization; pinned interests show proper names; generic title words no longer learned as interests; Summarizer API now gets an output language.
- E2E suite updated for the redesigned UI and a reload race; all 3 pass.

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
