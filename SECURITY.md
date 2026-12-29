# Security Policy

## Privacy Guarantees

AdsDND is built with strict privacy principles:
- **Zero telemetry:** No usage data, visited URLs, or blocked counts are sent anywhere.
- **Local storage only:** Settings, allowlists, custom domains, custom CSS selectors, and the short debug ring buffer live exclusively in browser storage (`chrome.storage` / `browser.storage`) and worker memory.
- **No runtime remote code execution:** All JavaScript executes locally from the extension package. Static DNR filter lists are compiled at build/CI time via `scripts/update-rules.js`.
- **Optional static-only self-updates (toggleable in Options):** When `autoUpdateEnabled` is on, AdsDND checks only three public static JSON files on `raw.githubusercontent.com/mbahau/adsdnd/main/` (`manifest.json` version, `rules/youtube_config.json`, `rules/cosmetic_selectors.json`) using `credentials: 'omit'` and strict schema/selector sanitization before saving locally. Turn it off in **Options** for strict offline mode.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, XSS in the popup/options UI, unsafe selector injection, or unintended permission escalation), please report it privately before disclosing publicly:

- Use **GitHub Private Vulnerability Reporting** on this repository (Security → Advisories → Report a vulnerability), or open an issue without sensitive exploit details requesting a private contact.

Please include:
- A concise description of the issue and potential impact.
- Steps to reproduce.
- Browser and version (Edge / Chrome / etc.).
