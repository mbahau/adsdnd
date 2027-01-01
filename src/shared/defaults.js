export const ALL_RULESET_IDS = ['ads_basic', 'privacy_trackers', 'youtube_rules', 'hotstar_rules'];

export const DYNAMIC_RULE_ID_RANGES = {
  ALLOWLIST_START: 1,
  ALLOWLIST_MAX: 4999,
  CUSTOM_BLOCK_START: 10000,
  CUSTOM_BLOCK_MAX: 14999
};

export const UPDATE_CONFIG = {
  REPO_URL: 'https://github.com/mbahau/adsdnd',
  RELEASES_URL: 'https://github.com/mbahau/adsdnd/releases',
  RAW_BASE_URL: 'https://raw.githubusercontent.com/mbahau/adsdnd/main',
  ALARM_NAME: 'adsdnd-check-updates',
  CHECK_INTERVAL_MINUTES: 1440 // 24 hours
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  youtubeEnabled: true,
  youtubeFastForward: true,
  youtubeHideAnnotations: false,
  cosmeticEnabled: true,
  debugMode: false,
  autoUpdateEnabled: true,
  rulesets: {
    ads_basic: true,
    privacy_trackers: true,
    youtube_rules: true,
    hotstar_rules: true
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

export const DEFAULT_UPDATES = {
  lastCheckedAt: null,
  lastError: null,
  latestVersion: null,
  updateAvailable: false,
  remoteYouTubeConfig: null,
  remoteYouTubeConfigVersion: null,
  remoteCosmeticSelectors: null,
  remoteCosmeticVersion: null
};

export const STORAGE_KEYS = {
  SETTINGS: 'adsdnd_settings',
  STATS: 'adsdnd_stats',
  UPDATES: 'adsdnd_updates'
};
