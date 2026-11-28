# MORPHIOSE Extension Report

**Version:** 0.1.0
**Platform:** Chrome / Chromium Manifest V3
**Architecture:** React + TypeScript + WXT + Dexie IndexedDB
**Operating model:** Local-first, no required account, no required backend

## 1. Executive summary

MORPHIOSE is a private intelligence reader for people who follow several websites and want one focused reading surface. It collects articles from explicitly approved RSS/Atom sources, normalizes and deduplicates them, applies deterministic topic rules, ranks them, and stores the result locally in the browser.

The extension is inspired by the convenience of a developer-news reader and the visual language of a digital matrix, but its core behavior is deliberately user-controlled: sources are approved by the user, permissions are requested per website, and reading state remains on the device.

The core loop is:

```text
Choose sources → grant site permission → discover/verify feeds → refresh
→ parse and deduplicate → match topics → rank → read, filter, save, annotate
```

## 2. User-facing surfaces

### New-tab dashboard

The new-tab override is the main MORPHIOSE experience. It contains:

- Matrix-inspired header and local-first status.
- Global search field for locally stored articles.
- “Enter the matrix” editorial heading and sync action.
- Search Chamber for scoped public-web searching.
- Website/node and topic/tag filters.
- For You, Latest, and Saved feed modes.
- Infinite scrolling through locally stored articles.
- Article cards with source, date, topic tags, ranking reasons, excerpt, and actions.
- Matrix Pulse rail showing local storage statistics and privacy posture.

### Search Chamber

The Search Chamber has two related capabilities:

1. **Local index search:** searches articles already collected by MORPHIOSE.
2. **Scoped public-web search:** takes a search term and creates a Google query restricted to the approved website domains using `site:` clauses.

For example, if the user chooses Shopify Partners News and searches `checkout extensibility`, MORPHIOSE opens a query scoped to that approved domain. It does not scrape arbitrary pages, bypass authentication, or add unapproved sites to the feed.

### Options / Control Room

The options page manages:

- Source preview and feed autodiscovery.
- Source enable, disable, remove, and health state.
- The curated default source pack.
- Topic rules with include and exclude phrases.
- Strict versus source-only matching behavior.
- Refresh interval and retention settings.
- JSON backup export/import.
- Optional Notion archive configuration.

### Toolbar popup

The popup saves the current browser page as a local article. It captures the title, URL, and an optional note, then stores the page immediately in the local reading queue.

### Side panel

The side panel uses the same local feed and triage model in a compact layout, allowing reading and note-taking while browsing another page.

## 3. Source and ingestion pipeline

MORPHIOSE does not assume that a supplied website URL is itself a feed. Source onboarding can preview a candidate URL and discover RSS or Atom links from HTML `<link rel="alternate">` declarations.

The ingestion pipeline is:

1. Validate the URL.
2. Request the exact host permission needed by the source.
3. Fetch the source through one bounded HTTP client.
4. Apply a 12-second default timeout and 1.5 MB response limit.
5. Send conditional `ETag` and `Last-Modified` headers when available.
6. Accept RSS, Atom, XML, plain text, or HTML needed for safe autodiscovery.
7. Parse the feed into normalized article metadata.
8. Canonicalize URLs and remove common tracking parameters.
9. Discover a feed when the original URL is a publisher page.
10. Apply topic matching and exclusions.
11. Rank eligible articles.
12. Upsert articles and article state transactionally into IndexedDB.
13. Record source health and fetch-run diagnostics.

The background worker refreshes enabled non-manual sources in bounded batches of four. One failed or slow publisher is recorded as a source-level error and does not crash the complete refresh.

## 4. Default source pack

The supplied pack contains 24 candidate sources, including Shopify Academy, Shopify Partners News, Marketing Dive, Social Media Today, The Drum, Contagious, DataReportal, Copyhackers, Smart Insights, MarTech, Prismic, Creator Economy, Debutify, Neil Patel, and Wingify.

The pack is loaded as disabled until the user deliberately enables it. The Drive folder is kept as a manual reference source rather than treated as a feed. Website URLs are candidates for autodiscovery; MORPHIOSE does not promise that every publisher exposes a compatible feed.

## 5. Topic and ranking system

Topics are local rules with:

- A display label.
- One or more include phrases.
- Optional exclude phrases.
- An enabled state.

Topic matching normalizes title and excerpt text. In strict mode, an article must match an enabled include phrase and must not match an exclusion. In source-only mode, articles from approved sources are eligible without requiring a topic match.

Ranking is deterministic and explainable:

- Recency: 0–40 points.
- Source priority: 0–25 points.
- Topic matches: 0–25 points.
- Novelty: 0–10 points.

The ranking reasons are stored with each article and shown as chips so the user can understand why an item entered the For You view.

## 6. Filtering, tags, and infinite scroll

The feed supports:

- For You: score-ranked approved-source articles.
- Latest: newest stored articles first.
- Saved: articles explicitly saved by the user.
- Website/node filter: restricts results to one enabled source.
- Topic/tag filter: restricts results to articles matched to one configured topic.
- Local search: searches title, excerpt, ranking reasons, and topic names inside the active filter scope.

Infinite scrolling is local-first. MORPHIOSE loads the first 24 matching articles, observes a sentinel near the bottom of the list with `IntersectionObserver`, and reveals the next batch when the user approaches it. When the local queue is exhausted, it can request one bounded background refresh with a 45-second guard to prevent request storms.

Cards use staggered opacity/transform entrance animation, while the dashboard has a scroll progress indicator and matrix depth layers. `prefers-reduced-motion` disables continuous or unnecessary motion.

## 7. Article triage and knowledge capture

Each article supports:

- Mark read / unread.
- Save / unsave.
- Add or edit a local note.
- Hide and undo hide.
- Queue for Notion archive.
- Open the original publisher URL.

State is stored separately from article metadata, so refreshing a feed does not overwrite the user’s reading state, saved state, or notes.

Keyboard support includes `/` for search and `j` / `k` for article navigation. Controls expose article-specific accessible names.

## 8. Storage model

Dexie manages an IndexedDB database named `signal` for backward compatibility with the original project identity. The database contains:

- `sources`: approved publisher sources and health metadata.
- `articles`: normalized article records and ranking data.
- `articleStates`: read, saved, hidden, notes, and sync state.
- `topics`: topic rules.
- `settings`: refresh, retention, and matching mode.
- `fetchRuns`: per-refresh diagnostics.
- `syncOutbox`: durable Notion operations.
- `digests`: local digest snapshots.

The database has a migration from version 1 to version 2 to add the article score index.

## 9. Background runtime

The Manifest V3 service worker:

- Registers installation and startup refreshes.
- Schedules a configurable Chrome alarm, with a minimum 15-minute interval.
- Handles manual refresh messages from the dashboard.
- Processes the optional Notion outbox after ingestion.
- Opens the MORPHIOSE dashboard from the keyboard command.

Chrome alarms cannot run while Chrome is fully closed or the computer is asleep. MORPHIOSE refreshes on startup and reports source freshness rather than pretending that background work is continuous.

## 10. Permissions and privacy

The extension requests optional HTTP/HTTPS host permissions rather than automatically receiving access to every website. Permission is requested when a user previews, adds, or enables a source. Removing a source attempts to revoke its host permission.

Core functionality does not require:

- A MORPHIOSE account.
- A hosted database.
- Paid APIs.
- Remote analytics.

Network requests are limited to user-approved source domains, optional Notion API requests after explicit setup, and the user-initiated scoped Google web-search action. Feed content is treated as untrusted data; it is parsed as metadata and is not injected as executable HTML.

## 11. Notion integration

Notion is an optional one-way archive. Saving an article to Notion first creates a durable local outbox entry. The background worker retries failed entries with exponential backoff and tracks pending, synced, or failed state on the article.

The integration uses a user-supplied token and database ID. The token is not bundled in the extension source. Users should understand that any credential stored on a personal browser is exposed to the device owner and potentially to sufficiently privileged software on that device.

## 12. Backup and portability

MORPHIOSE supports:

- Versioned JSON export of sources, topics, articles, states, settings, fetch runs, and related local data.
- Non-destructive JSON import/merge.
- OPML feed subscription import/export.

These features are intended to make the local-first model recoverable without requiring a hosted account.

## 13. Testing and verification

The current verification baseline is:

- TypeScript strict typecheck: passed.
- ESLint: passed.
- Vitest: 15 test files and 37 tests passed.
- Production WXT build: passed.
- Playwright extension tests exist for dashboard/options loading and local article triage. The local environment’s bundled headless Chromium has previously aborted before page creation, so live browser smoke was also used during debugging.

Coverage includes parsing, autodiscovery, HTTP safeguards, permissions, ranking, retention, backup, Notion outbox behavior, ingestion, UI rendering, and local triage.

## 14. Current limitations

1. Feed search is limited to articles already collected locally. Public-web search opens a scoped Google query rather than importing Google results into the local feed.
2. Feed freshness depends on publisher RSS/Atom availability and Chrome’s background lifecycle.
3. Some publisher pages may block extension requests, return HTTP errors, time out, or expose no compatible feed. These failures are shown per source.
4. Community comments, reactions, remote personalization, and cross-device synchronization are not part of the local core.
5. Gemini summaries or AI tagging are not enabled by default. API keys must never be embedded in the extension bundle or committed to the repository; use a newly generated key through a future BYO-key settings flow.
6. Notion is an optional archive, not a replacement for the local database.

## 15. Installation

1. Run `corepack pnpm build` from the project directory.
2. Open `chrome://extensions` in Chrome or Chromium.
3. Enable Developer mode.
4. Choose **Load unpacked**.
5. Select:

   `/Users/ahmedaboelsnoon/Desktop/Signal/.output/chrome-mv3`

6. Reload the extension after each new build.
7. Open the MORPHIOSE new tab, enter Control Room, enable chosen nodes, and grant the requested site permissions.
8. Return to the dashboard and select **Sync matrix**.

## 16. Security action required for the exposed Gemini key

The Gemini key shared in the project conversation must be revoked and replaced. It should not be placed in `wxt.config.ts`, React source, `.output`, Git, README files, or any distributed extension bundle. A future AI feature should use an explicit local BYO-key form with clear warnings, and the key should be excluded from backups unless the user deliberately opts in.
