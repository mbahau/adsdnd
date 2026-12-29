# Contributing to AdsDND

Thank you for helping keep AdsDND clean, fast, and maintainable!

> Working with an AI coding agent? See [AGENTS.md](AGENTS.md) for the single authoritative architecture, contract, and maintenance guide.

## Ways to Contribute

1. **Report a broken site:** Use the *Broken Site* issue template and include the URL plus which ruleset (`ads_basic`, `privacy_trackers`, or `youtube_rules`) causes the issue.
2. **Report a missed ad:** Use the *Missed Ad* issue template with the page URL and (if possible) the offending domain or CSS selector.
3. **Update YouTube selectors:** If YouTube updates its markup, edit `rules/youtube_config.json`, test locally via `edge://extensions` (reload), and open a PR.
4. **Improve the engine or UI:** Keep changes minimal, readable, and dependency-free.

## Local Checks Before Opening a PR

Requires Node.js 18+ (no `npm install` needed):

```bash
npm run validate
npm test
```

## Guidelines

- **Clean-room only:** Do not copy proprietary code, trademarks, or assets from other extensions.
- **No telemetry:** Do not add analytics, remote tracking, or unsolicited network requests inside the extension runtime.
- **Respect MV3 limits:** Keep static rulesets well within Chromium's guaranteed limits and always validate with `npm run validate`.
- **Keep third-party list licensing intact:** Any new filter list added to `rules/sources.json` must record its license in `rules/sources.json` and `rules/README.md`.
