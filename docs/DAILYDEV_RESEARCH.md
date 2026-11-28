# Local developer-feed research

This project uses the public, evidence-first approach described by [REA](https://github.com/morluto/rea): observe the public product surface, record behavior and limitations, and implement an independent local equivalent. It does not copy daily.dev source code, branding, assets, or private endpoints.

## Observable product shape

The public [daily.dev site](https://daily.dev/) presents a personalized developer-news feed with communities, search, bookmarks, custom feeds, notifications, and browser/mobile surfaces. The public API is documented separately at [api.daily.dev/public/v1](https://api.daily.dev/public/v1) and requires its own authentication/subscription rules.

## SIGNAL mapping

| Observable pattern | Local implementation |
| --- | --- |
| Personalized feed | Score-ranked “For you” view using recency, source priority, topic matches, and novelty |
| Latest feed | Local chronological “Latest” view |
| Bookmarks | IndexedDB article state with Saved filter |
| Search | Local title, excerpt, and match-reason search; top-bar and feed search stay synchronized |
| Sources/custom feeds | User-approved RSS/Atom sources, HTML autodiscovery, source pack, enable/disable controls |
| Notifications/remote activity | Deliberately omitted; no server or account is required |
| Communities/comments | Deliberately omitted from the first local slice; topics and notes cover the private reading workflow |

## Safety and limits

All collection is limited to public pages and feeds the user explicitly enables. SIGNAL requests Chrome host permissions for those sources, stores content and reading state locally, and reports per-source errors instead of hiding them. It does not attempt to bypass authentication, paid access, robots controls, rate limits, or anti-bot systems.

## Verification

The local feed is covered by unit/UI tests and Playwright extension tests. Real browser verification confirmed that the supplied source pack can be enabled, refreshed, and rendered as stored unread articles even when individual sources fail or time out.
