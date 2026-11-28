# SIGNAL release checklist

## Verified locally

- [x] Strict TypeScript, ESLint, unit tests, and Chrome MV3 build pass.
- [x] Chromium loads the unpacked MV3 dashboard and options pages through Playwright.
- [x] Core flow is implemented: approved source → bounded fetch → RSS/Atom parse → topic filter → dedupe → IndexedDB → feed → read/save/note.
- [x] JSON backup and OPML portability are implemented.
- [x] Notion outbox mock retry/idempotency is implemented without real credentials.
- [x] Notion Options setup includes warning, local token/database storage, and disconnect.
- [x] Popup saves the current active tab with an optional local note using `activeTab` only.
- [x] Source health, enable/disable/remove controls are visible in Options.
- [x] Articles support hide/undo, local notes, and optional Notion archive queue status/retry.
- [x] Side panel loads the compact local triage workflow.
- [x] Feed behavior settings persist topic mode, refresh interval, and retention days.
- [x] Dashboard sidebar and insight counts are backed by local IndexedDB state rather than placeholders.
- [x] Empty-state setup actions navigate to Options for first-run configuration.
- [x] Supplied source pack is preloaded in Options with one-click permission/enable flow and page-feed autodiscovery.
- [x] Real Chromium verification completed with the supplied source pack and local article output.
- [x] 15 Vitest files / 35 tests pass and 2 Chromium functional tests pass.

## Manual Chrome verification before personal use

1. Run `corepack pnpm build`.
2. Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select `.output/chrome-mv3`.
3. Open Options, add a feed, approve only its origin, add topics, then return to the new tab.
4. Click Refresh, verify source health, filter cards, save one, add a note, reload, and confirm state persists.
5. Export a JSON backup and test import on a disposable browser profile.

## Not shipped as live functionality

- Real Notion writes remain disconnected until the user supplies and explicitly tests their own integration token/database.
- No Chrome Web Store publication or deployment is performed.
- X collection, AI, Supabase, reader mode, highlights, and notifications remain optional follow-up work.
