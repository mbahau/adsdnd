# Security Policy

## Privacy Guarantees

CleanShield is built with strict privacy principles:
- **Zero telemetry:** No usage data, visited URLs, or blocked counts are sent anywhere.
- **Local storage only:** Settings, allowlists, custom domains, custom CSS selectors, and the short debug ring buffer live exclusively in browser storage (`chrome.storage`) / service worker memory.
- **No runtime remote code execution:** All JavaScript executes locally from the extension package. Community filter lists are compiled into static JSON at build time via `scripts/update-rules.js`.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, XSS in the popup/options UI, unsafe selector injection, or unintended permission escalation), please report it privately before disclosing publicly:

- Use **GitHub Private Vulnerability Reporting** on this repository (Security → Advisories → Report a vulnerability), or open an issue without sensitive exploit details requesting a private contact.

Please include:
- A concise description of the issue and potential impact.
- Steps to reproduce.
- Browser and version (Edge / Chrome / etc.).
