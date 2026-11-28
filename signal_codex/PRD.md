# SIGNAL — Product Requirements Document

## Vision
A personal intelligence dashboard for people who follow fast-moving domains and want only trusted sources. From `source -> signal -> insight -> knowledge -> action` with no algorithmic intrusion and no monthly costs for core usage.

## Personas
**Primary**: Egyptian Shopify/front-end developer and Meta Ads practitioner, also publishing under Scale the Matrix. Wants updates on Shopify ecosystem, CRO, Meta Ads, AI tooling, frontend frameworks, marketing insights; English and Arabic reading support. **Secondary**: other focused researchers who curate their own sources.

## Source policy
- User supplies specific websites, blogs, YouTube channels, GitHub release feeds, subreddits (when feed/API available), and topics.
- Site suggestions are editable onboarding examples only; never follow sources without deliberate user consent.
- Users can specify `source × topic` mapping and importance weighting, include/exclude expressions, groups, and temporary mutes.
- Cross-source deduplication retains all source attributions and routes to the publisher.
- Timelines/accounts: prioritize following publicly available publisher feeds; support official read-only OAuth/authorized APIs where free and approved. Optional manual X collector is opt-in and not a background scraper.

## Jobs to be done
1. Onboarding: add a URL, see detected feed and preview, choose group/topic, grant only needed host permission, save.
2. Daily catchup: fresh feed from selected sources, dated and ranked, with last fetched indicator and source health.
3. Triage: filter by subject/source/status, scan, open and mark read, hide irrelevance, save important items.
4. Knowledge capture: add a quick note, tags, takeaway and potential content idea. These persist locally immediately.
5. Notion archive: opt-in one-way export with reliable retry and page mapping, optional manual status push.
6. Privacy: no mandatory sign-in, inspect and revoke permissions, export/delete data, disconnect Notion.

## UX surfaces
**New Tab Dashboard**: header with system signal, refresh, command search, date and sync state; sidebar topic and source groups; center editorial cards; optional right digest/insight rail. Focus modes: `For You` (selected-source rank), `Latest`, `Unread`, `Saved`, `Digest`. `For You` means within approved sources only.
**Side panel**: current browsing context, narrow cards, notes and saved reading queue.
**Toolbar popup**: Save page, Follow this source, Open SIGNAL.
**Options**: sources (CRUD, preview, errors, import OPML), topics (phrase editor, test rule with sample titles), integrations (Notion setup, disconnect), schedule, storage and import/export, help.
**Reading**: default open original source; optional simplified reader only on sites that permit extraction and only user-triggered. Text highlights stored only on deliberate action.

## Design system
Palette: Terminal Black #0B0F0E; Off-white #F3F5F0; Matrix Green #00E676; Shopify Green #008060; Signal Violet #8B5CF6. Accessible neutral charcoal panels, grid alignment, small terminal-like metadata, generous editorial typography. Inter + JetBrains Mono with system fallback. Mobile-width side panel adapts; RTL article titles and notes support `dir=auto`.

## Functional priorities
**P0 (must work before anything else)**: project scaffold; permission-on-demand; RSS/Atom add + preview; subscription CRUD; background fetch; parse and normalized metadata; basic dedupe; local feed/search/filter; offline-cache; topic include/exclude filtering; save/read/note; source health and status; export backup; unit/E2E tests.
**P1 (core release)**: newtab, sidepanel, popup, polished settings; keyboard shortcuts; digest UI & in-browser notification if allowed; OPML import/export; advanced per-source/topic controls; Notion API personal integration with durable queued writes; full accessibility and security review.
**P2 (non-blocking add-ons)**: on-demand reader, highlights, manual X collector where compliant, AI key/on-device summaries and creator drafts, optional Supabase cross-browser state sync, advanced statistics. P2 modules must never block release.

## Suggested starting categories and websites — suggestions only, not auto-followed
- Shopify Platform: Shopify Partners News `https://www.shopify.com/partners/blog/topics/shopify-news`, Shopify Academy `https://www.shopifyacademy.com/page/catalog#type_article`.
- Marketing & Commerce: Marketing Dive `https://www.marketingdive.com/`, Social Media Today `https://www.socialmediatoday.com/`, The Drum `https://www.thedrum.com/`, Contagious `https://www.contagious.com/en`, DataReportal `https://datareportal.com/`.
- Specialized: `https://www.getlandra.com/blog`, `https://selzee.com/resources`, `https://b-plannow.com/en/blog/`, `https://robpalmer.com/blog`, `https://www.khod.io`.
These are **candidate website URLs**, NOT guaranteed feed endpoints. During onboarding, verify each feed and report unsupported sites honestly rather than scraping it by default.

## Daily workflow example
07:30 user launches Chrome; catch-up starts if needed; dashboard displays `Last updated 07:31` and any failed sources. Topic `Shopify` + unread gives 5 items. User opens 2, marks 1 saved with a note about theme extensibility, flags a content idea, and queues save to Notion. Internet goes offline: local state remains. When online, sync queue retries and the card shows `Synced to Notion` if successful. On another device, Notion archive is accessible; local feed state is not automatically synchronized unless separately enabled.

## Product metrics (private, device only; not telemetry)
Items fetched/matched/deduped; 7-day source failures; unread count; reading sessions from app UI (optional); save-to-read ratio; stale feed indicator; queued Notion writes; archive total. Do not send analytics anywhere.

## Acceptance
No unapproved sources in feed; article read + notes survive relaunch/offline; wrong tags do not bypass excludes; malformed feed cannot crash UI; source failures isolate; per-site permissions explicit; Notion integration off is entirely usable; no paid API required; unpacked extension built and tested.
