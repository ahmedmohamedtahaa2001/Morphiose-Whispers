# Baseline threat model

- Feed URLs and feed metadata are untrusted input. Future adapters must validate schemes, bound response sizes, sanitize text, and never execute feed HTML.
- The extension does not request broad host access at install. Source-specific host permission will be acquired only during deliberate source setup.
- No analytics, remote executable scripts, default backend, or embedded credentials are permitted.
- Local storage is convenient, not a security boundary. Optional Notion tokens must be clearly warned about and removable.
- The Notion client is disconnected until the user explicitly configures it; tokens are never synced, logged, or included in article export payloads.
