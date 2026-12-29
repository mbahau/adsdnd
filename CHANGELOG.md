# Changelog

All notable changes to AdsDND will be documented in this file.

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
