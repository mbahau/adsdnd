# AdsDND — Ads Do Not Disturb

[![CI](https://github.com/mbahau/adsdnd/actions/workflows/ci.yml/badge.svg)](https://github.com/mbahau/adsdnd/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Manifest-V3-green.svg)](manifest.json)

**AdsDND** is a lightweight, zero-telemetry, clean-room **Manifest V3** browser extension for **Microsoft Edge** and **Google Chrome** that unifies:

1. **General web ad & tracker blocking** driven by community-maintained filter lists (*Peter Lowe's Ad Servers*, *EasyList*, *EasyPrivacy*).
2. **YouTube-specific ad handling** (auto-skip skippable video ads, mute & fast-forward unskippable ads, hide banner/companion/overlay/feed ads, optional annotation hiding).
3. **Interactive element picker** (click any distracting element on a page to hide it permanently).
4. **Maintainable architecture** that separates the extension **engine** from updatable **rules & YouTube DOM selectors** — automated by a weekly GitHub Action.

---

## Features

- **Network-level ad & tracker blocking (`declarativeNetRequest`)**
  - Three independent static rulesets you can toggle on/off: `ads_basic`, `privacy_trackers`, and `youtube_rules`.
  - Runs natively inside the browser engine with minimal CPU and memory overhead.
- **YouTube Ad Handler (config-driven)**
  - Auto-clicks skip buttons on skippable ads.
  - Mutes and fast-forwards unskippable video ads (restoring your original mute state and playback speed afterward).
  - Hides masthead banners, feed ad cards, overlay banners, companion slots, and promoted slots.
  - Optional toggle to hide in-video cards/annotations.
  - Selectors live in [`rules/youtube_config.json`](rules/youtube_config.json) (and can be overridden in Options) so YouTube markup changes can be fixed without rewriting JavaScript.
- **Generic cosmetic filtering & Click-to-Remove picker**
  - Collapses leftover blank ad containers across websites.
  - Click any element directly on a page (`Esc` to cancel) to generate a reusable per-site CSS selector and persist it locally.
- **Controls, Allowlist & Debugging**
  - Global pause/resume toggle and per-site allowlist (pauses both network blocking and cosmetic/YouTube scripts on that site).
  - Custom blocked domains and custom CSS selectors.
  - Per-tab blocked counter badge & local-only debug log showing recently matched rules.
  - Full JSON **Export / Import** for backing up your settings and rules.
- **Self-Updates & Remote Selector Sync (MV3-safe)**
  - Daily (or manual **"Check for updates now"** in Options) static-only JSON check against `raw.githubusercontent.com/mbahau/adsdnd/main/` (`credentials: 'omit'`).
  - Refreshes `youtube_config.json` and `cosmetic_selectors.json` live **without reinstalling**, with strict schema & CSS-selector sanitization (never downloads executable code).
  - Detects newer extension releases and shows a clickable **Update available** banner in the Popup & Options page linking to GitHub Releases.
  - Can be turned **OFF** anytime in Options for strict offline mode.
- **Privacy First**
  - Zero analytics, zero telemetry, zero browsing data sent anywhere.
  - Everything stays local in extension storage.

---

## Browser Compatibility

| Browser | Package | Status |
| --- | --- | --- |
| **Microsoft Edge** | `dist/chromium/` (or repo root) | Supported & tested |
| **Google Chrome** | `dist/chromium/` (or repo root) | Supported & tested |
| **Mozilla Firefox 128+** | `dist/firefox/` | Supported & tested |
| **Brave / Arc / Opera / Vivaldi** | `dist/chromium/` | Compatible (Chromium MV3) |
| **Zen / LibreWolf / Floorp / Waterfox** | `dist/firefox/` | Compatible (Gecko MV3 128+) |
| **Safari 16.4+ (macOS / iOS)** | Convert `dist/chromium/` via `xcrun safari-web-extension-converter` | Convertible (not CI-tested on Windows/Linux) |
| **AI / Agent Browsers (Claude, Codex, AGY, Playwright/CDP)** | `dist/chromium/` | Works whenever the host allows Chromium user extensions; managed/sandboxed built-in webviews may restrict third-party extensions by policy |

---

## Build & Install

### 1. Build browser packages (optional for Edge/Chrome, required for Firefox)

```bash
node scripts/build.js
```

Outputs:
- `dist/chromium/` — Edge, Chrome, Brave, Arc, Opera, Vivaldi, Chromium-based AI browsers
- `dist/firefox/` — Firefox 128+ and Gecko-based forks (`background.scripts` + `browser_specific_settings.gecko` + `data_collection_permissions: { required: ["none"] }`)

### 2. Load Unpacked

**Edge / Chrome / Brave / Arc / Opera / Vivaldi / Chromium AI Browsers:**
1. Open `edge://extensions` or `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select `dist/chromium` (or the cloned repo root).

**Firefox 128+ / Zen / LibreWolf / Floorp / Waterfox:**
1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `dist/firefox/manifest.json`.

> **Note on `declarativeNetRequestFeedback`:** This permission is used strictly to power the local per-tab blocked-ad badge counter and the optional Debug Log inside the popup. No browsing data ever leaves your device.

---

## Maintenance Model (Engine vs. Rules)

Ad blockers break mostly because ad domains or page selectors change — not because the core engine breaks. AdsDND is designed to keep maintenance low:

| What changed? | Where to fix it |
| --- | --- |
| New ad/tracker domains on the web | Automatically refreshed weekly by [`.github/workflows/update-lists.yml`](.github/workflows/update-lists.yml) or manually via `npm run build:rules` |
| YouTube changed its skip button or ad slot class | Update [`rules/youtube_config.json`](rules/youtube_config.json) (or test live in **Options → YouTube Selector Config**) |
| A site breaks because of a blocked request | Pause AdsDND on that site from the popup and open a [Broken Site issue](.github/ISSUE_TEMPLATE/broken_site.md) |
| An ad slipped through on a specific site | Use **Pick & Hide Element** in the popup or open a [Missed Ad issue](.github/ISSUE_TEMPLATE/missed_ad.md) |

---

## Project Structure

```text
adsdnd/
├── manifest.json                 # Manifest V3 configuration (Edge & Chrome)
├── icons/                        # Generated PNG icons (16, 32, 48, 128)
├── rules/
│   ├── sources.json              # Upstream community filter list definitions
│   ├── ads_basic.json            # Compiled DNR static ruleset (ads)
│   ├── privacy_trackers.json     # Compiled DNR static ruleset (trackers)
│   ├── youtube_rules.json        # Curated DNR static ruleset (YouTube endpoints)
│   ├── cosmetic_selectors.json   # Shared generic ad-hiding CSS selectors
│   └── youtube_config.json       # Updatable YouTube DOM selector config
├── src/
│   ├── shared/                   # Defaults & rule normalization utilities
│   ├── background/               # MV3 service worker (DNR, allowlist, badge, debug log)
│   ├── content/                  # Cosmetic filter, YouTube handler, element picker
│   ├── popup/                    # Toolbar popup UI
│   └── options/                  # Full settings, rules, and backup/restore page
├── scripts/
│   ├── generate-icons.js         # Zero-dependency PNG icon generator
│   ├── update-rules.js           # Community filter-list fetcher & DNR compiler
│   └── validate.js               # Manifest, JSON, JS syntax, and MV3 limits validator
└── tests/
    └── rule-utils.test.js        # Built-in node:test unit tests
```

---

## Development

Requires **Node.js 18+** (zero npm runtime dependencies).

```bash
# Regenerate shield icons
npm run build:icons

# Fetch latest community filter lists and rebuild DNR JSON rulesets
npm run build:rules

# Validate manifest, rulesets, and JS syntax
npm run validate

# Run unit tests
npm test
```

---

## Licensing & Attribution

- **AdsDND source code** (everything outside compiled third-party filter lists): licensed under the **[MIT License](LICENSE)**.
- **Community filter lists** compiled into `rules/ads_basic.json` and `rules/privacy_trackers.json` are sourced from third-party maintainers and remain under their respective licenses (see [`rules/README.md`](rules/README.md)):
  - **EasyList & EasyPrivacy** — dual-licensed under **GPL-3.0** and **CC BY-SA 3.0** (https://easylist.to/)
  - **Peter Lowe's Ad and tracking server list** — free to use with attribution (https://pgl.yoyo.org/adservers/)

AdsDND is a **clean-room implementation** written from scratch. It contains no proprietary code, branding, or premium-bypass logic from any commercial ad blocker.

---

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines on submitting bug reports, selector fixes, and pull requests.

## Security

See [SECURITY.md](SECURITY.md) for how to report security issues and review AdsDND's privacy guarantees.
