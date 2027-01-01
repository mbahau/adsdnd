# AdsDND — Ads Do Not Disturb

[![CI](https://github.com/mbahau/adsdnd/actions/workflows/ci.yml/badge.svg)](https://github.com/mbahau/adsdnd/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-1.3.2-emerald.svg)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-green.svg)](manifest.json)

**AdsDND** is a lightweight, zero-telemetry, clean-room **Manifest V3** browser extension for **Microsoft Edge, Google Chrome, Mozilla Firefox 128+**, and compatible browsers that unifies:

1. **General web ad & tracker blocking** driven by community-maintained filter lists (*Peter Lowe's Ad Servers*, *EasyList*, *EasyPrivacy*).
2. **Two-layer YouTube ad handling** (pre-playback `MAIN`-world payload stripping + isolated-world skipper, mute/fast-forward, and banner/overlay/card hiding).
3. **Interactive element picker** (click any distracting element on a page to hide it permanently).
4. **MV3-safe self-updates & remote selector sync** (refresh YouTube/cosmetic JSON selectors live and get release notifications without reinstalling).
5. **Low-maintenance architecture** that separates the extension **engine** from updatable **rules & DOM selectors** — automated by GitHub Actions and cross-file drift validation.

---

## Features

- **Network-level ad & tracker blocking (`declarativeNetRequest`)**
  - Four independent static rulesets you can toggle on/off:
    - `ads_basic` — **12,000** rules (prioritizing *Peter Lowe's Ad Servers* + *EasyList* root domains)
    - `privacy_trackers` — **10,000** rules (*EasyPrivacy*)
    - `youtube_rules` — **10** curated YouTube ad & telemetry endpoints
    - `hotstar_rules` — **8** curated JioHotstar/Hotstar ad CDN & ad-analytics endpoints
  - Runs natively inside the browser engine with minimal CPU and memory overhead.
- **Two-Layer YouTube Ad Handler (config-driven)**
  - **Layer 1 (`MAIN` world — `youtube-blocker.js`):** strips `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, and `adBreakParams` from `ytInitialPlayerResponse`, `JSON.parse`, and `Response.prototype.json` before ads play.
  - **Layer 2 (isolated world — `youtube.js`):** detects ads via classic classes, 2025/2026 player overlay/badge selectors, and YouTube's yellow progress bar fallback; dispatches full pointer/mouse click events on skip buttons; mutes and fast-forwards unskippable video ads (restoring your original mute/speed on the exact `<video>` element); hides masthead banners, feed ad cards, overlays, promo cards, and optional annotations.
  - Selectors live in [`rules/youtube_config.json`](rules/youtube_config.json), sync automatically when updated remotely, and can be manually overridden in **Options**.
- **Generic cosmetic filtering & Click-to-Remove picker**
  - Collapses leftover blank ad containers across websites.
  - Click any element directly on a page (`Esc` to cancel) to generate a reusable per-site CSS selector and persist it locally.
- **Controls, Allowlist & Debugging**
  - Global pause/resume toggle and per-site allowlist (pauses network blocking, cosmetic hiding, and both YouTube layers on that site).
  - Custom blocked domains and custom CSS selectors.
  - Per-tab blocked counter badge & local-only debug log showing recently matched rules.
  - Full JSON **Export / Import** for backing up your settings and rules.
- **Self-Updates & Remote Selector Sync (MV3-safe)**
  - Daily (via `alarms`) or manual (**Check for updates now** in Options) static-only JSON check against `raw.githubusercontent.com/mbahau/adsdnd/main/` using `credentials: 'omit'` and `cache: 'no-store'`.
  - Refreshes `youtube_config.json` and `cosmetic_selectors.json` live **without reinstalling**, with strict schema & CSS-selector sanitization (**never** downloads executable code).
  - Precedence: **bundled defaults → remote synced selectors → your manual override**.
  - Detects newer extension releases and displays a clickable **Update available** banner in the Popup & Options page linking to GitHub Releases.
  - Toggle **Auto-check for updates** off anytime in Options for strict offline mode.
- **Privacy First**
  - Zero analytics, zero telemetry, zero browsing data sent anywhere.
  - Everything stays local in extension storage.

---

## Browser Compatibility

| Browser | Package | Status |
| --- | --- | --- |
| **Microsoft Edge** | `dist/chromium/` (or repo root) | Supported & tested (`159`) |
| **Google Chrome** | `dist/chromium/` (or repo root) | Supported & tested (`159`) |
| **Mozilla Firefox 128+** | `dist/firefox/` | Supported & tested (`162`) |
| **Brave / Arc / Opera / Vivaldi** | `dist/chromium/` | Compatible (Chromium MV3) |
| **Zen / LibreWolf / Floorp / Waterfox** | `dist/firefox/` | Compatible (Gecko MV3 128+) |
| **Safari 16.4+ (macOS / iOS)** | Convert `dist/chromium/` via `xcrun safari-web-extension-converter` | Convertible (not CI-tested on Windows/Linux) |
| **AI / Agent Browsers (Claude, Codex, AGY, Playwright/CDP)** | `dist/chromium/` | Works whenever the host allows Chromium user extensions; managed/sandboxed built-in webviews may restrict third-party extensions by policy |

---

## Quick Start (Build & Install)

### 1. Clone the repository

```bash
git clone https://github.com/mbahau/adsdnd.git
cd adsdnd
```

### 2. Build browser packages *(optional for Edge/Chrome, required for Firefox)*

```bash
node scripts/build.js
```

Outputs:
- `dist/chromium/` — Edge, Chrome, Brave, Arc, Opera, Vivaldi, and Chromium-based AI browsers (`minimum_chrome_version: "111"`)
- `dist/firefox/` — Firefox 128+ and Gecko-based forks (`background.scripts`, `browser_specific_settings.gecko`, `strict_min_version: "128.0"`, `data_collection_permissions: { required: ["none"] }`)

### 3. Load Unpacked

**Edge / Chrome / Brave / Arc / Opera / Vivaldi / Chromium AI Browsers:**
1. Open `edge://extensions` or `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `dist/chromium` (or the cloned repo root).

**Firefox 128+ / Zen / LibreWolf / Floorp / Waterfox:**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `dist/firefox/manifest.json`.

> **Tip after updating:** Reload the extension on `edge://extensions` / `chrome://extensions` **and** refresh open YouTube tabs so the `MAIN`-world script re-attaches cleanly.
>
> **Note on `declarativeNetRequestFeedback`:** Used strictly to power the local per-tab blocked-ad badge counter and the optional Debug Log inside the popup. No browsing data ever leaves your device.

---

## Maintenance Model (Engine vs. Rules)

Ad blockers break mostly because ad domains or page selectors change — not because the core engine breaks. AdsDND keeps maintenance low:

| What changed? | Where to fix it |
| --- | --- |
| New ad/tracker domains on the web | Automatically refreshed weekly by [`.github/workflows/update-lists.yml`](.github/workflows/update-lists.yml) or manually via `node scripts/update-rules.js --strict` |
| YouTube changed its skip button or ad slot class | Update [`rules/youtube_config.json`](rules/youtube_config.json) (users pick it up automatically via remote selector sync, or override in **Options**) |
| A site breaks because of a blocked request | Pause AdsDND on that site from the popup and open a [Broken Site issue](.github/ISSUE_TEMPLATE/broken_site.md) |
| An ad slipped through on a specific site | Use **Pick & Hide Element** in the popup or open a [Missed Ad issue](.github/ISSUE_TEMPLATE/missed_ad.md) |
| Cross-file drift (versions, rulesets, storage keys, IPC, APIs) | Automatically caught by `node scripts/validate.js --dist` and CI |

---

## Project Structure

```text
adsdnd/
├── AGENTS.md                     # Single canonical guide & propagation matrix for AI agents
├── CHANGELOG.md                  # Release history
├── CONTRIBUTING.md               # Contribution guidelines
├── LICENSE                       # MIT License (source code)
├── SECURITY.md                   # Security policy & privacy guarantees
├── manifest.json                 # Base Manifest V3 config (Chromium)
├── package.json                  # Scripts & metadata (zero runtime dependencies)
├── icons/                        # Generated PNG icons (16, 32, 48, 128)
├── rules/
│   ├── README.md                 # Third-party filter-list attribution & licenses
│   ├── sources.json              # Upstream community filter-list definitions
│   ├── ads_basic.json            # Compiled DNR static ruleset (12,000 rules)
│   ├── privacy_trackers.json     # Compiled DNR static ruleset (10,000 rules)
│   ├── youtube_rules.json        # Curated DNR static ruleset (10 rules)
│   ├── cosmetic_selectors.json   # Shared generic ad-hiding CSS selectors
│   └── youtube_config.json       # Updatable YouTube DOM selector config
├── src/
│   ├── shared/
│   │   ├── ext-api.js            # Cross-browser namespace shim (`browser ?? chrome`)
│   │   ├── defaults.js           # Settings, update config, DNR ID ranges, storage keys
│   │   └── rule-utils.js         # Parsers, sanitizers, version compare, DNR builders
│   ├── background/
│   │   └── service-worker.js     # DNR sync, alarms self-updater, badge, debug log, router
│   ├── content/
│   │   ├── youtube-blocker.js    # MAIN-world pre-playback ad payload stripper
│   │   ├── youtube.js            # Isolated-world YouTube skipper, fast-forwarder & hider
│   │   ├── cosmetic.js           # Generic + remote + per-site CSS hiding
│   │   └── picker.js             # On-demand interactive click-to-remove element picker
│   ├── popup/                    # Toolbar popup UI & update banner
│   └── options/                  # Full settings, rules, self-update & backup/restore UI
├── scripts/
│   ├── build.js                  # Builds dist/chromium and dist/firefox
│   ├── generate-icons.js         # Zero-dependency PNG icon generator
│   ├── update-rules.js           # Community filter-list fetcher & DNR compiler
│   ├── validate.js               # Manifest, ruleset, syntax & cross-file sync validator
│   └── test-browsers.js          # Real headless Chrome, Edge & Firefox smoke test runner
├── tests/
│   └── rule-utils.test.js        # Built-in node:test unit tests
└── .github/
    ├── workflows/
    │   ├── ci.yml                # Build, validate (--dist) & unit tests on push/PR
    │   └── update-lists.yml      # Weekly automated community filter-list update PR
    └── ISSUE_TEMPLATE/
        ├── broken_site.md
        └── missed_ad.md
```

---

## Development

Requires **Node.js 18+** (zero npm runtime dependencies). Commands use `node` directly so they work identically across macOS, Linux, and Windows PowerShell:

```bash
# Build dist/chromium and dist/firefox packages
node scripts/build.js

# Validate source + both dist manifests, DNR rulesets, JS syntax & cross-file sync contracts
node scripts/validate.js --dist

# Run unit tests (built-in node:test)
node --test tests/*.test.js

# Run real headless smoke tests in installed Chrome, Edge & Firefox
node scripts/test-browsers.js

# Fetch latest community filter lists and rebuild DNR JSON rulesets
node scripts/update-rules.js --strict

# Regenerate shield icons
node scripts/generate-icons.js
```

---

## Licensing & Attribution

- **AdsDND source code** (everything outside compiled third-party filter lists): licensed under the **[MIT License](LICENSE)**.
- **Community filter lists** compiled into `rules/ads_basic.json` and `rules/privacy_trackers.json` are sourced from third-party maintainers and remain under their respective licenses (see [`rules/README.md`](rules/README.md)):
  - **EasyList & EasyPrivacy** — dual-licensed under **GPL-3.0** and **CC BY-SA 3.0** (https://easylist.to/)
  - **Peter Lowe's Ad and tracking server list** — free to use with attribution (https://pgl.yoyo.org/adservers/)

AdsDND is a **clean-room implementation** written from scratch. It contains no proprietary code, branding, or premium-bypass logic from any commercial ad blocker.

---

## Contributing & AI Agents

- Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for bug reports, selector fixes, and PR guidelines.
- Working with an AI coding agent (Codex, Claude Code, Antigravity/AGY, Cursor, Copilot, Gemini CLI)? Read [AGENTS.md](AGENTS.md) for the single canonical architecture guide and change-propagation matrix.

## Security

See [SECURITY.md](SECURITY.md) for vulnerability reporting and full privacy details.
