# Changelog

All notable changes to CleanShield will be documented in this file.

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
