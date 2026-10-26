# Morphiose Whispers

**A private, local-first intelligence reader for Chrome.**

Morphiose Whispers helps you follow the topics and sources you choose, triage new articles, and keep useful notes without requiring an account or a hosted backend. It runs as a Chrome extension with a new-tab dashboard, side panel, popup, and options page.

## Features

- **Your sources, your choice:** Add RSS/Atom feeds, discover feeds from pages, and enable or remove sources yourself. The extension requests host access only when you enable a source.
- **A focused reading queue:** Filter and rank articles by topic, freshness, and source; search, deduplicate, save, mark read, hide, and undo.
- **Local knowledge capture:** Keep notes and reading state in browser storage, and export or restore a backup. OPML is supported for feed portability.
- **Opportunities workspace:** Track selected public job feeds and APIs, manage application status and follow-ups, and use editable links for external searches.
- **Optional integrations:** Notion archiving is opt-in. The core reader works without Notion, AI services, or a hosted account.
- **Designed with privacy in mind:** Feed data and personal reading state stay in your browser by default. The extension does not scrape logged-in sites or run a background collector for them.

## Install in Chrome

There is no Chrome Web Store release yet. Build the extension locally and load it as an unpacked extension:

1. Install Node.js 20 or newer and [pnpm](https://pnpm.io/).
2. Clone this repository and install dependencies:

   ```bash
   corepack pnpm install
   ```

3. Create a production build:

   ```bash
   corepack pnpm build
   ```

4. Open `chrome://extensions` and turn on **Developer mode**.
5. Choose **Load unpacked** and select the generated `.output/chrome-mv3` directory.

Open the extension's Options page to configure sources and topics. Use the new tab dashboard to read, and the toolbar popup or side panel for quick actions.

## Development

```bash
corepack pnpm install
corepack pnpm dev
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
```

To run the browser end-to-end tests:

```bash
corepack pnpm test:e2e
```

The `test:e2e` script builds the extension before running Playwright. For a fast credential-pattern scan, run `corepack pnpm secrets:check`.

## Privacy and permissions

- Core feed, notes, and reading data are stored locally in the browser.
- Network requests are made to sources you choose. Optional host permissions are requested when you enable a source.
- Notion is an optional integration. Connecting it sends the items you choose to archive to your configured Notion workspace; its token is stored locally by the extension.
- Chrome alarms can refresh Opportunities while Chrome is running, but cannot wake a sleeping computer or run after Chrome has been fully shut down.
- External search links open the selected public site. Morphiose Whispers does not scrape authenticated job boards or bypass site access controls.

Review requested permissions and optional integrations before use, and only enable sources and services you trust.

## Project structure

```text
src/
  entrypoints/   Dashboard, background worker, popup, side panel, and options
  features/      Feed, ranking, search, reader, tagging, and opportunities
  core/          Shared domain logic
  adapters/      Feed adapters
  infra/         Browser, storage, and HTTP infrastructure
  integrations/  Optional third-party integrations
tests/           Unit and browser end-to-end tests
```

The extension is built with [WXT](https://wxt.dev/), React, TypeScript, and Dexie/IndexedDB. See [`signal_codex/ARCHITECTURE.md`](./signal_codex/ARCHITECTURE.md) for architecture notes and [`CHANGELOG.md`](./CHANGELOG.md) for project updates.

## Contributing

Bug reports and focused contributions are welcome. Please run lint, typecheck, tests, and a production build before submitting changes. When adding a source adapter, use public endpoints, validate links, and add fixture-based tests for successful and invalid responses.

## Project status

This project is under active development. There is no Chrome Web Store release yet, and optional features such as AI services and cross-device sync are not part of the local-first core.
# Morphiose-Whispers
# Morphiose-Whispers
