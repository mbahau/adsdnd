import { ext } from '../shared/ext-api.js';
import {
  ALL_RULESET_IDS,
  DEFAULT_SETTINGS,
  DEFAULT_STATS,
  DEFAULT_UPDATES,
  DYNAMIC_RULE_ID_RANGES,
  STORAGE_KEYS,
  UPDATE_CONFIG
} from '../shared/defaults.js';
import {
  buildDnrAllowRule,
  buildDnrBlockRule,
  compareVersions,
  isHostnameAllowlisted,
  isValidCssSelector,
  mergeSettings,
  normalizeDomain,
  sanitizeCosmeticSelectors,
  sanitizeYouTubeConfig
} from '../shared/rule-utils.js';

const MAX_DEBUG_ENTRIES = 50;
const tabBlockedCounts = new Map(); // tabId -> number
const debugLog = []; // ring buffer of recent matches (local memory only)
let statsPersistTimer = null;
let stateLoaded = false;
let cachedStats = { ...DEFAULT_STATS };
let cachedSettings = mergeSettings(DEFAULT_SETTINGS, null);
let cachedUpdates = { ...DEFAULT_UPDATES };

function formatUpdatesSummary(updates) {
  return {
    currentVersion: ext.runtime.getManifest?.().version || '0.0.0',
    lastCheckedAt: updates.lastCheckedAt,
    lastError: updates.lastError,
    latestVersion: updates.latestVersion,
    updateAvailable: updates.updateAvailable,
    remoteYouTubeConfigVersion: updates.remoteYouTubeConfigVersion,
    remoteCosmeticVersion: updates.remoteCosmeticVersion,
    releasesUrl: UPDATE_CONFIG.RELEASES_URL
  };
}

async function loadState(force = false) {
  if (stateLoaded && !force) {
    return { settings: cachedSettings, stats: cachedStats, updates: cachedUpdates };
  }
  const data = await ext.storage.local.get([
    STORAGE_KEYS.SETTINGS,
    STORAGE_KEYS.STATS,
    STORAGE_KEYS.UPDATES
  ]);
  cachedSettings = mergeSettings(DEFAULT_SETTINGS, data[STORAGE_KEYS.SETTINGS]);
  const rawStats = data[STORAGE_KEYS.STATS];
  cachedStats = {
    totalBlocked: Number.isFinite(rawStats?.totalBlocked) ? rawStats.totalBlocked : 0,
    youtubeAdsSkipped: Number.isFinite(rawStats?.youtubeAdsSkipped) ? rawStats.youtubeAdsSkipped : 0
  };
  const rawUpdates = data[STORAGE_KEYS.UPDATES];
  cachedUpdates = rawUpdates && typeof rawUpdates === 'object'
    ? { ...DEFAULT_UPDATES, ...rawUpdates }
    : { ...DEFAULT_UPDATES };
  stateLoaded = true;
  return { settings: cachedSettings, stats: cachedStats, updates: cachedUpdates };
}

async function syncUpdateAlarm(settings) {
  if (!ext.alarms) return;
  try {
    if (settings.autoUpdateEnabled) {
      const existing = await ext.alarms.get(UPDATE_CONFIG.ALARM_NAME);
      if (!existing) {
        await ext.alarms.create(UPDATE_CONFIG.ALARM_NAME, {
          delayInMinutes: 10,
          periodInMinutes: UPDATE_CONFIG.CHECK_INTERVAL_MINUTES
        });
      }
    } else {
      await ext.alarms.clear(UPDATE_CONFIG.ALARM_NAME);
    }
  } catch {
    // Ignore if alarms API unavailable
  }
}

async function fetchJsonNoCreds(url, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function checkForUpdates() {
  const currentVersion = ext.runtime.getManifest?.().version || '0.0.0';
  const base = UPDATE_CONFIG.RAW_BASE_URL;
  const next = {
    ...cachedUpdates,
    lastCheckedAt: new Date().toISOString(),
    lastError: null
  };

  try {
    const [remoteManifest, remoteYt, remoteCosmetic] = await Promise.all([
      fetchJsonNoCreds(`${base}/manifest.json`),
      fetchJsonNoCreds(`${base}/rules/youtube_config.json`),
      fetchJsonNoCreds(`${base}/rules/cosmetic_selectors.json`)
    ]);

    if (typeof remoteManifest?.version === 'string') {
      next.latestVersion = remoteManifest.version.trim();
      next.updateAvailable = compareVersions(next.latestVersion, currentVersion) > 0;
    }

    const sanitizedYt = sanitizeYouTubeConfig(remoteYt);
    if (sanitizedYt) {
      next.remoteYouTubeConfig = sanitizedYt;
      next.remoteYouTubeConfigVersion = typeof remoteYt?.version === 'string' ? remoteYt.version : null;
    }

    const sanitizedCosmetic = sanitizeCosmeticSelectors(remoteCosmetic?.selectors);
    if (sanitizedCosmetic) {
      next.remoteCosmeticSelectors = sanitizedCosmetic;
      next.remoteCosmeticVersion = typeof remoteCosmetic?.version === 'string' ? remoteCosmetic.version : null;
    }
  } catch (err) {
    next.lastError = err?.message || 'Update check failed';
  }

  cachedUpdates = next;
  await ext.storage.local.set({ [STORAGE_KEYS.UPDATES]: cachedUpdates });
  return cachedUpdates;
}

async function saveSettings(next) {
  cachedSettings = mergeSettings(DEFAULT_SETTINGS, next);
  await ext.storage.local.set({ [STORAGE_KEYS.SETTINGS]: cachedSettings });
  await syncDeclarativeNetRequest(cachedSettings);
  await syncUpdateAlarm(cachedSettings);
  return cachedSettings;
}

function scheduleStatsPersist() {
  if (statsPersistTimer) return;
  statsPersistTimer = setTimeout(async () => {
    statsPersistTimer = null;
    try {
      await ext.storage.local.set({ [STORAGE_KEYS.STATS]: cachedStats });
    } catch {
      // Ignore storage write race during service worker shutdown
    }
  }, 1500);
}

function pushDebugEntry(entry) {
  debugLog.unshift({
    time: new Date().toISOString(),
    ...entry
  });
  if (debugLog.length > MAX_DEBUG_ENTRIES) {
    debugLog.length = MAX_DEBUG_ENTRIES;
  }
}

async function syncDeclarativeNetRequest(settings) {
  // 1. Sync static rulesets
  const enableRulesetIds = [];
  const disableRulesetIds = [];

  for (const id of ALL_RULESET_IDS) {
    if (settings.enabled && settings.rulesets[id] !== false) {
      enableRulesetIds.push(id);
    } else {
      disableRulesetIds.push(id);
    }
  }

  await ext.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds,
    disableRulesetIds
  });

  // 2. Sync dynamic rules (allowlist + custom blocked domains)
  const existingDynamic = await ext.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingDynamic.map((r) => r.id);
  const addRules = [];

  if (settings.enabled) {
    let allowId = DYNAMIC_RULE_ID_RANGES.ALLOWLIST_START;
    for (const domain of settings.allowlist) {
      if (allowId > DYNAMIC_RULE_ID_RANGES.ALLOWLIST_MAX) break;
      addRules.push(buildDnrAllowRule(allowId++, domain, 100));
    }

    let blockId = DYNAMIC_RULE_ID_RANGES.CUSTOM_BLOCK_START;
    for (const domain of settings.customBlockedDomains) {
      if (blockId > DYNAMIC_RULE_ID_RANGES.CUSTOM_BLOCK_MAX) break;
      addRules.push(buildDnrBlockRule(blockId++, domain, { priority: 2 }));
    }
  }

  await ext.declarativeNetRequest.updateDynamicRules({
    removeRuleIds,
    addRules
  });
}

async function updateBadgeForTab(tabId, url) {
  if (typeof tabId !== 'number' || tabId < 0) return;

  try {
    if (!cachedSettings.enabled) {
      await ext.action.setBadgeText({ tabId, text: 'OFF' });
      await ext.action.setBadgeBackgroundColor({ tabId, color: '#6b7280' });
      return;
    }

    let hostname = null;
    if (url && /^https?:\/\//i.test(url)) {
      hostname = normalizeDomain(new URL(url).hostname);
    }

    if (hostname && isHostnameAllowlisted(hostname, cachedSettings.allowlist)) {
      await ext.action.setBadgeText({ tabId, text: '||' });
      await ext.action.setBadgeBackgroundColor({ tabId, color: '#d97706' });
      return;
    }

    const count = tabBlockedCounts.get(tabId) || 0;
    const text = count > 999 ? '999+' : count > 0 ? String(count) : '';
    await ext.action.setBadgeText({ tabId, text });
    await ext.action.setBadgeBackgroundColor({ tabId, color: '#059669' });
  } catch {
    // Tab may have closed before badge update completed
  }
}

async function refreshActiveTabBadge() {
  try {
    const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
    if (tab?.id != null) {
      await updateBadgeForTab(tab.id, tab.url);
    }
  } catch {
    // Ignore when no active window
  }
}

// Initialize on install / startup
ext.runtime.onInstalled.addListener(async () => {
  const { settings } = await loadState();
  await ext.storage.local.set({
    [STORAGE_KEYS.SETTINGS]: settings,
    [STORAGE_KEYS.STATS]: cachedStats,
    [STORAGE_KEYS.UPDATES]: cachedUpdates
  });
  await syncDeclarativeNetRequest(settings);
  await syncUpdateAlarm(settings);
  await refreshActiveTabBadge();
});

ext.runtime.onStartup.addListener(async () => {
  const { settings } = await loadState();
  await syncDeclarativeNetRequest(settings);
  await syncUpdateAlarm(settings);
  await refreshActiveTabBadge();
});

if (ext.alarms?.onAlarm) {
  ext.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm?.name !== UPDATE_CONFIG.ALARM_NAME) return;
    await loadState();
    if (cachedSettings.autoUpdateEnabled) {
      await checkForUpdates();
    }
  });
}

// Keep cached settings in sync when changed directly in storage
ext.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes[STORAGE_KEYS.SETTINGS]) {
    cachedSettings = mergeSettings(DEFAULT_SETTINGS, changes[STORAGE_KEYS.SETTINGS].newValue);
  }
  if (changes[STORAGE_KEYS.STATS]) {
    const raw = changes[STORAGE_KEYS.STATS].newValue;
    cachedStats = {
      totalBlocked: Number.isFinite(raw?.totalBlocked) ? raw.totalBlocked : 0,
      youtubeAdsSkipped: Number.isFinite(raw?.youtubeAdsSkipped) ? raw.youtubeAdsSkipped : 0
    };
  }
  if (changes[STORAGE_KEYS.UPDATES]) {
    const raw = changes[STORAGE_KEYS.UPDATES].newValue;
    cachedUpdates = raw && typeof raw === 'object' ? { ...DEFAULT_UPDATES, ...raw } : { ...DEFAULT_UPDATES };
  }
});

// Track matched network rules for badge counters & local debug log
if (ext.declarativeNetRequest.onRuleMatchedDebug) {
  ext.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    const ruleId = info.rule?.ruleId;
    const rulesetId = info.rule?.rulesetId;
    const isDynamic = !rulesetId || rulesetId === '_dynamic' || rulesetId === 'dynamic';
    if (
      isDynamic &&
      typeof ruleId === 'number' &&
      ruleId >= DYNAMIC_RULE_ID_RANGES.ALLOWLIST_START &&
      ruleId <= DYNAMIC_RULE_ID_RANGES.ALLOWLIST_MAX
    ) {
      return;
    }

    const tabId = info.request?.tabId;
    if (typeof tabId === 'number' && tabId >= 0) {
      tabBlockedCounts.set(tabId, (tabBlockedCounts.get(tabId) || 0) + 1);
      updateBadgeForTab(tabId, info.request?.initiator || null);
    }
    cachedStats.totalBlocked += 1;
    scheduleStatsPersist();

    if (cachedSettings.debugMode) {
      let host = info.request?.url || '';
      try {
        host = new URL(info.request.url).hostname;
      } catch {
        // Keep raw value
      }
      pushDebugEntry({
        type: 'network',
        rulesetId: info.rule?.rulesetId || 'dynamic',
        ruleId: info.rule?.ruleId,
        target: host,
        tabId
      });
    }
  });
}

// Reset per-tab counter on navigation, clean up on close
ext.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    tabBlockedCounts.set(tabId, 0);
    updateBadgeForTab(tabId, tab.url);
  }
});

ext.tabs.onRemoved.addListener((tabId) => {
  tabBlockedCounts.delete(tabId);
});

// Message router for popup, options, and content scripts
ext.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true; // Async response
});

async function handleMessage(message, sender) {
  await loadState();

  switch (message?.type) {
    case 'GET_STATE': {
      let activeTab = null;
      try {
        const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
        activeTab = tab || null;
      } catch {
        // Fallback when called without active tab
      }
      const url = activeTab?.url || '';
      let hostname = null;
      if (/^https?:\/\//i.test(url)) {
        hostname = normalizeDomain(new URL(url).hostname);
      }
      const isYouTube = Boolean(hostname && (hostname === 'youtube.com' || hostname.endsWith('.youtube.com') || hostname === 'youtube-nocookie.com' || hostname.endsWith('.youtube-nocookie.com')));
      return {
        settings: cachedSettings,
        stats: cachedStats,
        updates: formatUpdatesSummary(cachedUpdates),
        activeTab: activeTab
          ? {
              id: activeTab.id,
              url,
              hostname,
              isYouTube,
              isAllowlisted: hostname ? isHostnameAllowlisted(hostname, cachedSettings.allowlist) : false,
              blockedCount: tabBlockedCounts.get(activeTab.id) || 0
            }
          : null,
        debugLog: cachedSettings.debugMode ? debugLog.slice(0, MAX_DEBUG_ENTRIES) : []
      };
    }

    case 'UPDATE_SETTINGS': {
      const patch = message.patch || {};
      const next = {
        ...cachedSettings,
        ...patch,
        rulesets: {
          ...cachedSettings.rulesets,
          ...(patch.rulesets && typeof patch.rulesets === 'object' ? patch.rulesets : {})
        }
      };
      const saved = await saveSettings(next);
      await refreshActiveTabBadge();
      return { settings: saved };
    }

    case 'TOGGLE_ALLOWLIST': {
      const domain = normalizeDomain(message.hostname);
      if (!domain) throw new Error('Invalid hostname');
      const exists = cachedSettings.allowlist.includes(domain);
      const allowlist = exists
        ? cachedSettings.allowlist.filter((d) => d !== domain)
        : [...cachedSettings.allowlist, domain];
      const saved = await saveSettings({ ...cachedSettings, allowlist });
      await refreshActiveTabBadge();
      return { settings: saved, allowlisted: !exists };
    }

    case 'ADD_CUSTOM_SELECTOR': {
      const domain = normalizeDomain(message.hostname);
      const selector = typeof message.selector === 'string' ? message.selector.trim() : '';
      if (!domain) throw new Error('Invalid hostname');
      if (!isValidCssSelector(selector)) throw new Error('Invalid CSS selector');

      const current = cachedSettings.customSelectors[domain] || [];
      const updated = current.includes(selector) ? current : [...current, selector];
      const customSelectors = { ...cachedSettings.customSelectors, [domain]: updated };
      const saved = await saveSettings({ ...cachedSettings, customSelectors });
      return { settings: saved };
    }

    case 'START_PICKER': {
      const [tab] = await ext.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) {
        throw new Error('Element picker works on standard http/https pages only.');
      }
      await ext.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['src/content/picker.js']
      });
      return { started: true };
    }

    case 'REPORT_YOUTUBE_AD': {
      const tabId = sender?.tab?.id;
      if (typeof tabId === 'number' && tabId >= 0) {
        tabBlockedCounts.set(tabId, (tabBlockedCounts.get(tabId) || 0) + 1);
        await updateBadgeForTab(tabId, sender.tab.url);
      }
      cachedStats.youtubeAdsSkipped += 1;
      cachedStats.totalBlocked += 1;
      scheduleStatsPersist();

      if (cachedSettings.debugMode) {
        pushDebugEntry({
          type: 'youtube',
          rulesetId: 'youtube_handler',
          ruleId: message.reason || 'skip',
          target: message.detail || 'youtube.com',
          tabId
        });
      }
      return { stats: cachedStats };
    }

    case 'REPORT_HOTSTAR_AD': {
      const tabId = sender?.tab?.id;
      if (typeof tabId === 'number' && tabId >= 0) {
        tabBlockedCounts.set(tabId, (tabBlockedCounts.get(tabId) || 0) + 1);
        await updateBadgeForTab(tabId, sender.tab.url);
      }
      cachedStats.totalBlocked += 1;
      scheduleStatsPersist();

      if (cachedSettings.debugMode) {
        pushDebugEntry({
          type: 'hotstar',
          rulesetId: 'hotstar_handler',
          ruleId: message.reason || 'skip',
          target: message.detail || 'hotstar.com',
          tabId
        });
      }
      return { stats: cachedStats };
    }

    case 'CLEAR_DEBUG_LOG': {
      debugLog.length = 0;
      return { debugLog: [] };
    }

    case 'RESET_STATS': {
      if (statsPersistTimer) {
        clearTimeout(statsPersistTimer);
        statsPersistTimer = null;
      }
      cachedStats = { ...DEFAULT_STATS };
      tabBlockedCounts.clear();
      await ext.storage.local.set({ [STORAGE_KEYS.STATS]: cachedStats });
      await refreshActiveTabBadge();
      return { stats: cachedStats };
    }

    case 'CHECK_UPDATES': {
      const updates = await checkForUpdates();
      return { updates: formatUpdatesSummary(updates) };
    }

    case 'CLEAR_REMOTE_UPDATES': {
      cachedUpdates = { ...DEFAULT_UPDATES };
      await ext.storage.local.set({ [STORAGE_KEYS.UPDATES]: cachedUpdates });
      return { updates: formatUpdatesSummary(cachedUpdates) };
    }

    case 'IMPORT_SETTINGS': {
      if (!message.settings || typeof message.settings !== 'object' || Array.isArray(message.settings)) {
        throw new Error('Imported file must contain a JSON object');
      }
      const saved = await saveSettings(message.settings);
      await refreshActiveTabBadge();
      return { settings: saved };
    }

    default:
      throw new Error(`Unknown message type: ${String(message?.type)}`);
  }
}
