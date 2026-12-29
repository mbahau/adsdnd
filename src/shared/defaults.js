export const ALL_RULESET_IDS = ['ads_basic', 'privacy_trackers', 'youtube_rules'];

export const DYNAMIC_RULE_ID_RANGES = {
  ALLOWLIST_START: 1,
  ALLOWLIST_MAX: 4999,
  CUSTOM_BLOCK_START: 10000,
  CUSTOM_BLOCK_MAX: 14999
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  youtubeEnabled: true,
  youtubeFastForward: true,
  youtubeHideAnnotations: false,
  cosmeticEnabled: true,
  debugMode: false,
  rulesets: {
    ads_basic: true,
    privacy_trackers: true,
    youtube_rules: true
  },
  allowlist: [],
  customBlockedDomains: [],
  customSelectors: {},
  youtubeConfigOverride: null
};

export const DEFAULT_STATS = {
  totalBlocked: 0,
  youtubeAdsSkipped: 0
};

export const STORAGE_KEYS = {
  SETTINGS: 'cleanshield_settings',
  STATS: 'cleanshield_stats'
};
