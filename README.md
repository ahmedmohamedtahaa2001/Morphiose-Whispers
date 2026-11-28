# MORPHIOSE Whispers

**A private, local-first intelligence reader for e-commerce, marketing and AI — as an Android app and a Chrome extension.**

MORPHIOSE follows the sources you choose, ranks what's new with a taste model that learns on your device, and keeps your saved reads, notes and job pipeline on your own phone or browser. No account, no ads, no tracking, no backend.

<p align="center">
  <img src="docs/screenshots/mobile-feed.png" width="200" alt="Feed screen with the cinematic hero and ranked articles">
  <img src="docs/screenshots/mobile-article.png" width="200" alt="Article sheet with reader mode, AI summary, notes and Notion archive">
  <img src="docs/screenshots/mobile-pulse.png" width="200" alt="Pulse screen with the weekly recap chart and streak">
  <img src="docs/screenshots/mobile-jobs.png" width="200" alt="Jobs screen with match scores and eligibility">
</p>
<p align="center"><img src="docs/screenshots/extension-reader.png" width="640" alt="Chrome extension reader window with Save to Notion"></p>

## Download and install

Both installers live in the [`releases/`](releases) folder of this repository.

### Android app (APK)

1. On your phone, open **[`releases/MORPHIOSE-1.1.0.apk`](https://github.com/ahmedmohamedtahaa2001/Morphiose-Whispers/raw/main/releases/MORPHIOSE-1.1.0.apk)** and download it.
2. Open the downloaded file. If Android asks, allow your browser or Files app to **install unknown apps**.
3. Tap **Install**, then open **MORPHIOSE**.

Requires Android 7.0 or newer. To install from a computer instead: `adb install releases/MORPHIOSE-1.1.0.apk`.

### Chrome extension

1. Download **[`releases/morphiose-extension-v1.1.0.zip`](https://github.com/ahmedmohamedtahaa2001/Morphiose-Whispers/raw/main/releases/morphiose-extension-v1.1.0.zip)** and unzip it (or clone the repo and use the ready-built [`extension/`](extension) folder).
2. Open `chrome://extensions` and switch on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Open a new tab — that's your dashboard. Settings live under the extension's **Options**.

Works in Chrome, Edge, Brave and other Chromium browsers.

## Getting started (2 minutes)

1. Open **Control room** (the sliders icon) → **Curated library** → **Enable** the categories you care about. Only sources that publish a live feed are switched on.
2. Pull down on the Feed (or press **Resync news** in the extension) to fetch. A source's first sync looks back 14 days, so even weekly newsletters show up immediately.
3. Optional: **Topics → Add the 7 digest topics** to tag and filter the feed by area, and **Pulse → Nudges** for a daily read-later reminder and a Monday recap.
4. Save anything from any app with **Share → MORPHIOSE** (Android) or the toolbar popup / right-click menu (Chrome).
5. Notion (no password — an *integration secret*):
   1. At [notion.so/profile/integrations](https://www.notion.so/profile/integrations) create an **Internal** integration and copy its **Internal Integration Secret** (`ntn_…`).
   2. In Notion, open the page or database clips should go to → **⋯ → Connections → Add connection** → your integration.
   3. In **Options → Notion web clipper** (Chrome) or **Control room → Data & archive** (Android) paste the secret (or press **Paste**). MORPHIOSE connects by itself, shows *Connected to &lt;workspace&gt;* and lists the databases shared with the integration.
   4. Press **Use** on one, or **Create & use this database** inside a shared page. Optionally paste a database link to select that database directly. The secret stays on your device; **Disconnect** removes it.

> **Android tip:** with Battery Saver on, Android cuts network access for apps that are not on screen. Keep MORPHIOSE open during a big first sync, or set it to *Unrestricted* in **Settings → Apps → MORPHIOSE → Battery**. Sources interrupted that way are retried automatically the next time you open the app.

## What it covers — the e-commerce & marketing digest

A curated library of **345 sources** (142 with verified live feeds, including 20 Substack newsletters and 40+ Medium tags), checked against the live web by an automated feed audit. Sites without a feed are listed as *website only* and stay off.

| Area | Examples |
| --- | --- |
| **Shopify & Shopify development** — Liquid, themes, apps, APIs, storefront performance | Shopify Engineering, Shopify *In Stock* (Substack), Shopify dev changelog, DEV `#shopify`, Medium *Shopify Development* |
| **E-commerce & DTC** | Practical Ecommerce, Modern Retail, Triple Whale, Retailgentic, A Better Lemonade Stand |
| **Media buying & performance marketing** — Meta, Google & TikTok Ads, creative testing, attribution | Jon Loomer, Common Thread Collective, Google Ads & Commerce blog, *Because of Marketing*, Medium *Google Ads · TikTok Ads · Attribution* |
| **Marketing engineering, MarTech, tracking, analytics, CRO & growth engineering** | Chiefmartec, MarTech.org, The Martech Weekly, Amplitude, PostHog, Growth.Design, *Full-Stack Growth* |
| **Claude & Claude Code** — marketing use cases, agents, skills, workflows | Claude blog, Anthropic News, Claude Code releases, Simon Willison, Latent Space, Kieran Flanagan, *Behind the Craft*, DEV `#claude`, Medium *Claude Code* |
| **n8n & marketing automation** | n8n blog, n8n on Medium, Medium `#n8n`, DEV `#n8n`, Josh Pocock, Sabrina Ramonov, *GenAI Unplugged* |
| **Freelancing, client acquisition, pricing, positioning & agency building** | Close, Double Your Freelancing, Ness Labs, OkDork, *Freelance Magic*, *How To Go Freelance*, Medium *Client Acquisition · Agency* |

The full list, with the reasoning behind it, is in [`docs/ecommerce_marketing_resource_directory.md`](docs/ecommerce_marketing_resource_directory.md). You can add any site yourself: paste a feed or page URL (including Medium, Substack, DEV, Reddit and GitHub pages) and MORPHIOSE finds the feed and previews it before you follow. Blogs with no feed at all can still be followed — their posts are read from the blog's index page.

## Features

- **Feed** — local ranking with a taste model (opens, reads, saves, hides; older behavior fades), diversification, duplicate clustering across sources, search, topic/tag/website/time filters, *more / less like this*, swipe to save or hide.
- **Reader mode** — opens articles in a clean pop-up window (Chrome) or inside the article sheet (Android) with headings, images, links and code intact, adjustable text size, dark/sepia/light themes, and auto-“read” when you reach the end. Article HTML is sanitized before display.
- **Medium via Freedium** — Medium stories (medium.com, its subdomains and custom-domain publications) are read in full through [Freedium](https://github.com/Freedium-cfd), falling back to the original page; switch it off or change the Freedium address in settings.
- **Notion web clipper** — save any article to Notion with its full text as Notion blocks (headings, lists, quotes, code, images, links), plus your note, highlight, tags and cover. Pick or create the database from inside the app; properties are matched to your database’s own columns. Clip from the reader, the toolbar popup (uses the page as you see it, including logged-in pages), the right-click menu, or the Archive button.
- **AI summaries** — optional Gemini summaries run only when you tap them, with your own API key stored on the device.
- **Pulse** — weekly recap, reading streak, read-later queue with snooze, daily digest, and an editable view of what the taste model learned (pin, mute, reset).
- **Jobs (Opportunities)** — remote and freelance boards matched to Shopify, media buying, AI-builder and dev tracks, with eligibility checks ("open worldwide" vs. "US only"), scam flags, a status pipeline, notes, follow-ups, quick searches, communities and reusable proposal snippets.
- **Product Hunting** — scans Chinese wholesale stores, groups the same product across stores and languages, and scores it transparently (demand, margin after shipping and ads, MOQ, momentum, competition, risks). On Android, JS-only stores render in a hidden in-app browser; *Verify* lets you pass a store's bot check once.
- **Capture** — save any link with an optional note and highlighted quote.
- **Your data** — JSON backup and import, Markdown export of saved reads, optional Notion archive, OPML support in the extension.

## Privacy

Everything — library, reading history, notes, learned interests and credentials — is stored locally (IndexedDB / Android app storage). Network requests go only to the sources you enable, plus Gemini, Notion or Freedium when you use them. In Chrome each of those is an optional permission requested at the moment you first need it. Exports are files you choose to share.

## Build from source

Requirements: Node.js 20+ and pnpm (via `corepack`). For Android also **JDK 21** (Gradle 8.14 does not run on newer JDKs) and the Android SDK (platform 36, build-tools 36).

```bash
corepack pnpm install

# Chrome extension → .output/chrome-mv3 and ./extension
corepack pnpm build && node scripts/package-extension.mjs

# Android app → mobile/android/app/build/outputs/apk/release/app-release.apk
export JAVA_HOME=/path/to/jdk-21 ANDROID_HOME=/path/to/android-sdk
corepack pnpm mobile:apk          # signed release (needs your own keystore, see mobile/README.md)
corepack pnpm mobile:apk:debug    # debug build, no keystore needed
corepack pnpm mobile:dev          # browser preview of the mobile UI at http://localhost:5180
```

Quality checks:

```bash
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test                                             # unit tests
corepack pnpm test:e2e                                         # extension end-to-end (Playwright)
LIVE_NET=1 corepack pnpm vitest run tests/live/feed-audit.live.test.ts   # re-audit the source library against the live web
```

Android specifics — how the extension's browser APIs map to the phone (native HTTP, share target, notifications, offscreen renderer) and how release signing works — are documented in [`mobile/README.md`](mobile/README.md).

## Project structure

```text
src/
  features/      Ingestion, ranking & taste, search, reader, recap, reminders, opportunities, product hunting
  features/sources/   Curated library, digest sources, feed audit, page-list reader for feedless blogs
  core/          Shared domain logic (topics, jobs, feed discovery)
  adapters/      RSS/Atom parsing
  infra/         Storage (Dexie/IndexedDB), HTTP, browser permissions
  integrations/  Notion
  components/    Chrome extension UI (new tab, side panel, popup, options)
  entrypoints/   Extension entrypoints and background worker
mobile/          Android app: mobile-first UI + Capacitor native project (see mobile/README.md)
releases/        Installable APK and extension zip
tests/           Unit tests, live-network audits, Playwright e2e
docs/            Resource directory and screenshots
```

## Contributing

Bug reports and focused pull requests are welcome. Please run lint, typecheck and tests before submitting. When adding sources, prefer public feeds, then re-run the feed audit so the library stays accurate.

See [`CHANGELOG.md`](CHANGELOG.md) for release notes.
