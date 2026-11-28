# Decisions

## 2026-10-16 — Sprint 0 foundation

- Start with WXT + React + TypeScript strict mode so MV3 entrypoints share one build system.
- Keep the first UI slice honest and local-first: it displays zero items until an approved source is configured.
- Use a restrained depth language (surface layering, glow, focus states) rather than continuous parallax in the reading dashboard; accessibility and scanability take priority.
- Request only `alarms` and `storage` at install. Per-origin feed permissions will be requested during deliberate source setup.
