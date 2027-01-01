# Changelog

All notable changes to AdsDND will be documented in this file.

## [1.3.2] - 2027-01-02

### Added
- **Two-layer JioHotstar / Hotstar ad handling:**
  - Added static DNR ruleset `rules/hotstar_rules.json` (8 conservative rules blocking `hesads.akamaized.net`, `ads.hotstar.com`, `videoads.hotstar.com`, `fp-analytics.hotstar.com`, `events-analytics.hotstar.com`, `cws-hotstar.conviva.com`, `hotstar.com/ads/`, and `jiohotstar.com/ads/` without blocking core playback/auth/BFF APIs).
  - Added `src/content/hotstar-blocker.js` (`MAIN` world, `document_start`) to prune `intervention_data` (`interventions`, `preroll`, `midroll`, `ad_breaks`, `ad_cues`, `sources[].meta.midroll`) from `window.__NEXT_DATA__`, `JSON.parse`, and `Response.prototype.json`.
  - Added `src/content/hotstar.js` (isolated world, `document_start`) + `rules/hotstar_config.json` to hide Hotstar ad overlays (`div[data-testid^="bbtype-video"]`, `div[data-testid^="bbtype-image"]`, companion ads), click visible Skip Ad buttons, mute and fast-forward unskippable/SSAI ads without seeking to `video.duration`, and restore audio/playback speed afterward.
  - Added `REPORT_HOTSTAR_AD` message handler in `service-worker.js`, `hotstar_rules` toggle in Options, cross-file sync checks in `scripts/validate.js`, and unit tests in `tests/hotstar-blocker.test.js`.

## [1.3.1] - 2027-01-01

### Changed
- Refreshed community filter lists (`rules/ads_basic.json` and `rules/privacy_trackers.json`) from upstream sources.

### Fixed
- Ignore dynamic allowlist rule matches (`id` 1–4999) in `onRuleMatchedDebug` so allowlisted sites do not inflate blocked counters or debug logs, and clear any pending `statsPersistTimer` on `RESET_STATS`.
- Enforce the 500-char CSS selector length limit in `youtube.js`, avoid fast-forwarding/double-reporting in the same tick as clicking a skip button, and treat omitted boolean flags in partial `adsdnd_settings` objects as enabled in `cosmetic.js` and `youtube.js`.
- Extend `youtube-blocker.js` `JSON.parse` inspection to `adBreakParams`, `adBreakHeartbeatParams`, and `onResponseReceivedEndpoints`, and include `/youtubei/v1/reel/` in `Response.prototype.json` inspection.

## [1.3.0] - 2026-12-29

### Added
- **MV3-safe self-updates & remote selector sync:**
  - Added daily `alarms`-based update checker (plus manual **"Check for updates now"** and **"Use bundled selectors"** controls in Options).
  - Fetches only static public JSON (`manifest.json` version, `rules/youtube_config.json`, `rules/cosmetic_selectors.json`) from `raw.githubusercontent.com/mbahau/adsdnd/main/` using `credentials: 'omit'` — never downloads executable code.
  - Strictly validates and sanitizes fetched selectors/config (`compareVersions`, `sanitizeCosmeticSelectors`, `sanitizeYouTubeConfig`) before storing in `adsdnd_updates`; merges with precedence `bundled → remote → user override`.
  - Shows a clickable **Update available** banner in the Popup & Options page when a newer extension version is released on GitHub.
  - Can be disabled via `autoUpdateEnabled` in Options for strict offline mode.
- Extended `scripts/validate.js` to also verify `UPDATES_KEY` sync across `defaults.js`, `cosmetic.js`, and `youtube.js`, and added unit tests for all self-update helpers.

## [1.2.0] - 2026-12-29

### Added
- **Cross-browser MV3 support** via `src/shared/ext-api.js` (`globalThis.browser ?? globalThis.chrome`) across background, popup, options, and content scripts (zero remaining bare `chrome.*` calls).
- **Zero-dependency multi-browser builder** (`scripts/build.js`):
  - `dist/chromium/` — Edge, Chrome, Brave, Arc, Opera, Vivaldi, and Chromium-based AI browsers (when user extensions are allowed).
  - `dist/firefox/` — Firefox 128+, Zen, LibreWolf, Floorp, and Waterfox (`background.scripts`, `browser_specific_settings.gecko.id`, `strict_min_version: "128.0"`, and `data_collection_permissions: { required: ["none"] }`).
- **Real browser smoke test runner** (`scripts/test-browsers.js`) testing installed Chrome, Edge (CDP `Extensions.loadUnpacked`), and Firefox (WebDriver BiDi `webExtension.install`).
- Extended `scripts/validate.js --dist` and CI workflow to build and validate both `dist/chromium` and `dist/firefox`.
- Documented browser compatibility matrix (including Safari conversion via Xcode and AI/agent browser notes) in `README.md` and `AGENTS.md`.

## [1.1.0] - 2026-12-29

### Changed
- Renamed project from **CleanShield** to **AdsDND** (*Ads Do Not Disturb*).

### Fixed
- **YouTube ads slipping through the newer 2025/2026 player UI:**
  - Added `src/content/youtube-blocker.js` running in `MAIN` world at `document_start` to strip `adPlacements`, `playerAds`, `adSlots`, `adBreakHeartbeatParams`, and `adBreakParams` from `ytInitialPlayerResponse`, `JSON.parse`, and `Response.prototype.json` (`/youtubei/v1/player`, `/youtubei/v1/next`).
  - Upgraded `src/content/youtube.js` ad detection beyond `.ad-showing`/`.ad-interrupting` to also detect visible `.ytp-ad-player-overlay-layout`, `.ytp-ad-badge`, skip/preview containers, and YouTube's yellow ad progress bar.
  - Added full pointer/mouse click dispatch sequence (`pointerdown` → `mousedown` → `pointerup` → `mouseup` → `click`) plus text/aria-label skip button fallback scoped strictly to active ad states.
  - Faster reaction loop (`30ms` observer debounce, `200ms` active check) with `loadedmetadata`/`durationchange` seek retries and hidden promo card container (`.ytp-ad-player-overlay-layout__player-card-container`).
  - Added live `data-adsdnd-yt` DOM flag sync so pausing AdsDND or turning off the YouTube handler disables the `MAIN`-world stripper as well.

## [1.0.0] - 2026-12-29

### Added
- Clean-room Manifest V3 architecture compatible with Microsoft Edge and Google Chrome.
- Three toggleable static `declarativeNetRequest` rulesets: `ads_basic`, `privacy_trackers`, and `youtube_rules`.
- Community filter-list compiler (`scripts/update-rules.js`) supporting hosts-format lists (Peter Lowe's Ad Servers) and ABP-format domain lists (EasyList, EasyPrivacy).
- Config-driven YouTube ad handler (`src/content/youtube.js` + `rules/youtube_config.json`): auto-skip skippable ads, mute & fast-forward unskippable ads (restoring user state), hide banners/overlays/feed promos, and optional annotation hiding.
- Generic cosmetic ad-hiding content script (`src/content/cosmetic.js`) with per-site custom CSS selectors.
- Interactive click-to-remove element picker (`src/content/picker.js`) with hover highlighting, `Esc` cancel, and persistent per-site rules.
- Toolbar popup UI with global toggle, per-site allowlist pause, YouTube toggle, per-tab blocked badge count, and local-only debug log drawer.
- Full Options page for ruleset toggles, allowlist management, custom blocked domains, custom cosmetic selectors, YouTube selector JSON overrides, and settings export/import.
- Zero-dependency PNG icon generator, validation script, built-in `node:test` unit tests, CI workflow, and weekly automated filter-list update workflow.
