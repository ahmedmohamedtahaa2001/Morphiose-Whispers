# Blockers and limitations

No critical implementation blocker is currently known.

Environment note: the Playwright extension test requires the full Chromium channel on macOS; the Playwright headless-shell binary cannot start extensions in this managed environment. The verified command uses the installed full Chromium channel.

Product limitations:

- RSS/Atom feeds are publisher-controlled and are not guaranteed exhaustive.
- The background worker cannot run while Chrome is fully closed.
- Notion is mock-tested only until the user configures a real integration.
