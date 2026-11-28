# SIGNAL — Technical Architecture

## 1. Core idea
SIGNAL is a Chrome MV3 extension with new-tab UX, sidebar and toolbar popup. Local-first architecture means no login, paid hosting or backend is required for core functionality. The user's selected sources are the only ingestion origin. Notion is an optional long-term archive; Supabase is a future opt-in sync layer only.

## 2. System diagram
```mermaid
flowchart TD
U[User-approved source URLs] --> P[Permission + discovery]
P --> A[Source adapters: RSS/Atom/Official feeds]
A --> F[MV3 Fetch scheduler + cache]
F --> N[Normalize + sanitize + dedupe]
N --> T[Topic include/exclude rules]
T --> R[Explainable ranking]
R --> DB[(IndexedDB / Dexie)]
DB --> UI[New Tab / Side Panel / Popup]
UI --> S[Local save, read state, notes]
S --> DB
S --> Q[Durable Notion outbox]
Q --> NO[(User's Notion Reading Hub)]
SYNC[Optional Supabase Sync] -. opt-in .- DB
X[Optional manual X page collector] -. click-to-collect only .-> N
```

## 3. Runtime surfaces
- `newtab`: core dashboard and topic/source filtering.
- `background`: registers alarms, optional permissions, command handlers and scheduled ingestion; short resumable work.
- `sidepanel`: reading queue and notes while browsing.
- `popup`: follow current site and save current URL.
- `options`: config, source validation, export/import, integrations.
- `content script`: only when explicitly invoked for feed discovery or supported optional X page extraction; do not install broad auto-running scripts.

## 4. Data movement and trust
Source page/feeds are untrusted network content. No remote HTML injection or executing article scripts. Fetch bounded payloads; validate URLs, redirects and XML structures; normalize canonical links carefully; never turn a failed source into a global failure. Use source provenance to prove a match came from an explicit allowlist. Article metadata in IndexedDB; saved state and notes treated as permanent until explicitly removed. Batch fetch with concurrency limits and per-host delays. Authorization to arbitrary sites is granted per origin at time of subscription. Avoid private-network fetch targets.

## 5. Matching semantics
A source must be approved and enabled. Under `strict`, article must match ≥1 enabled include phrase/topic and no active exclude. Under `source_only`, all items from approved sources are eligible except global/source exclusions. Topic matching operates on normalized title and summary; not full-text by default. Score is deterministic: recency 0-40 + source preference 0-25 + matched topics 0-25 + novelty 0-10. Surface `matchedReasons` in UI. Avoid promising exact relevance and provide per-source diagnostics.

## 6. Important caveats
1. Chrome alarms cannot wake a sleeping computer or work when Chrome is fully shut down. Resume on restart and mark freshness visibly.
2. Chrome new-tab override cannot be toggled programmatically within the same installed extension as an ordinary runtime preference; disabling typically requires changing the extension/browser configuration or separate build. Provide a `Open Dashboard` alternative and clear UI notice, not a fake toggle.
3. Notion writes from a personal extension can be implemented via authorized API access, but local token storage has risk and cannot be treated as secret from the device owner or malicious extensions with sufficient access. Public multi-user OAuth needs secure server-side secrets.
4. A private timeline from an arbitrary platform is not a generic capability. Use permitted official APIs or explicit manual extraction of user-visible content only where allowed, never password/session capture.
5. RSS feeds are not guaranteed exhaustive or instant; the source publisher controls freshness.
6. Zero-cost means core software works locally; optional hosted services and third-party API quotas may change.

## 7. ADRs
ADR-001: WXT over custom MV3 boilerplate for React/TS DX.
ADR-002: Dexie/IndexedDB for feed and durable state, chrome.storage for small settings.
ADR-003: optional Notion archive, never hard dependency.
ADR-004: no generic HTML scraping in MVP; feeds and authorized APIs first.
ADR-005: no paid X API in free core; manual capture module feature-flagged.
ADR-006: no Supabase until cross-device state sync becomes necessary.
ADR-007: explicit approved-source invariant enforced in core domain layer, not just UI.

## 8. Future sync protocol
If enabled later: Supabase Auth PKCE, per-user RLS, versioned sync metadata, optimistic concurrency policy, tombstones, encrypted-in-transit only, no service_role client credentials. Design merge rules before implementation: local timestamp for notes with conflict backup, set-union for saved flags only if agreed, deterministic read status resolution. Never overwrite local notes silently.
