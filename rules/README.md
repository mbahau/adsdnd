# Filter Lists & Attribution

The compiled JSON rulesets in this directory are generated from publicly available, community-maintained filter lists by `scripts/update-rules.js` (zero runtime downloads in the browser).

## Sources & Licenses

| Output File | Upstream Source | License |
| --- | --- | --- |
| `ads_basic.json` | [Peter Lowe's Ad and tracking server list](https://pgl.yoyo.org/adservers/) | Free to use with attribution |
| `ads_basic.json` | [EasyList](https://easylist.to/) | GPL-3.0 / CC BY-SA 3.0 |
| `privacy_trackers.json` | [EasyPrivacy](https://easylist.to/) | GPL-3.0 / CC BY-SA 3.0 |
| `youtube_rules.json` | AdsDND curated YouTube ad endpoints | MIT |
| `youtube_config.json` | AdsDND curated YouTube DOM selectors | MIT |
| `hotstar_rules.json` | AdsDND curated JioHotstar/Hotstar ad endpoints | MIT |
| `hotstar_config.json` | AdsDND curated JioHotstar/Hotstar DOM selectors | MIT |
| `cosmetic_selectors.json` | AdsDND curated generic cosmetic selectors | MIT |

All AdsDND **source code** is licensed under the [MIT License](../LICENSE). The compiled third-party filter lists (`ads_basic.json`, `privacy_trackers.json`) remain governed by their respective upstream licenses listed above.
