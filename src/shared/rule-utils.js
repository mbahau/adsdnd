const DOMAIN_REGEX = /^(?!-)(?:[a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;

export const DEFAULT_BLOCK_RESOURCE_TYPES = [
  'script',
  'image',
  'sub_frame',
  'xmlhttprequest',
  'ping',
  'media',
  'object',
  'other'
];

// Core domains that should never be accidentally blocked by automated list parsing
export const PROTECTED_DOMAINS = new Set([
  'localhost',
  'github.com',
  'githubusercontent.com',
  'google.com',
  'www.google.com',
  'youtube.com',
  'www.youtube.com',
  'youtu.be',
  'googlevideo.com',
  'ytimg.com',
  'microsoft.com',
  'live.com',
  'office.com',
  'cloudflare.com',
  'jsdelivr.net',
  'wikipedia.org'
]);

/**
 * Normalize a user-supplied URL or hostname into a bare lowercase ASCII domain.
 * Returns null if invalid.
 */
export function normalizeDomain(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim().toLowerCase();
  if (!value) return null;

  // Strip protocol if provided
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  // Strip path, query, hash
  value = value.split(/[/?#]/)[0];
  // Strip userinfo if any
  if (value.includes('@')) value = value.split('@').pop();
  // Strip port
  value = value.replace(/:\d+$/, '');
  // Strip trailing dot
  value = value.replace(/\.+$/, '');
  // Strip leading wildcard or www.
  value = value.replace(/^\*\./, '').replace(/^www\./, '');

  if (!value || value.length > 253) return null;
  if (!DOMAIN_REGEX.test(value)) return null;
  return value;
}

/**
 * Returns true if hostname matches an allowlist entry (exact or subdomain).
 */
export function isHostnameAllowlisted(hostname, allowlist) {
  const host = normalizeDomain(hostname);
  if (!host || !Array.isArray(allowlist) || allowlist.length === 0) return false;
  return allowlist.some((entry) => {
    const allowed = normalizeDomain(entry);
    if (!allowed) return false;
    return host === allowed || host.endsWith(`.${allowed}`);
  });
}

/**
 * Light safety check for CSS selectors entered by users or the element picker.
 */
export function isValidCssSelector(selector) {
  if (typeof selector !== 'string') return false;
  const trimmed = selector.trim();
  if (!trimmed || trimmed.length > 500) return false;
  // Disallow style-block injection tokens (allow valid CSS child combinator `>`)
  if (/[{};<]/.test(trimmed)) return false;
  if (/\/\*|\*\//.test(trimmed)) return false;
  return true;
}

/**
 * Extract domains from a plain hosts or domain-per-line list (e.g., Peter Lowe's list).
 */
export function parseHostsList(text) {
  const domains = new Set();
  if (typeof text !== 'string') return domains;

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('!')) continue;

    // Remove inline comments
    const withoutComment = line.split('#')[0].trim();
    if (!withoutComment) continue;

    const parts = withoutComment.split(/\s+/);
    const candidate = parts.length >= 2 && (parts[0] === '0.0.0.0' || parts[0] === '127.0.0.1')
      ? parts[1]
      : parts[0];

    const domain = normalizeDomain(candidate);
    if (domain && !PROTECTED_DOMAINS.has(domain)) {
      domains.add(domain);
    }
  }

  return domains;
}

/**
 * Extract pure domain block entries from an ABP-style filter list (EasyList / EasyPrivacy).
 * Conservative parser: only keeps clean `||domain^` and `||domain^$third-party` rules
 * to avoid false positives and guarantee valid MV3 declarativeNetRequest rules.
 */
export function parseAbpDomainList(text) {
  const entries = new Map(); // domain -> { thirdParty: boolean }
  if (typeof text !== 'string') return entries;

  const lines = text.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip comments, headers, exception rules, cosmetic/scriptlet rules
    if (
      line.startsWith('!') ||
      line.startsWith('[') ||
      line.startsWith('@@') ||
      line.includes('##') ||
      line.includes('#@#') ||
      line.includes('#?#') ||
      line.includes('#$#')
    ) {
      continue;
    }

    // Match strict domain-level rules: ||example.com^ or ||example.com^$options
    const match = line.match(/^\|\|([a-z0-9.-]+)\^(?:\$([a-z0-9,=-]+))?$/i);
    if (!match) continue;

    const domain = normalizeDomain(match[1]);
    if (!domain || PROTECTED_DOMAINS.has(domain)) continue;

    const optionsRaw = match[2] ? match[2].toLowerCase().split(',') : [];
    // Skip rules with domain= exclusions, negations, redirects, csp, etc.
    if (optionsRaw.some((opt) => opt.includes('=') || opt.startsWith('~') || opt === 'popup' || opt === 'document' || opt === 'elemhide' || opt === 'generichide' || opt === 'genericblock')) {
      continue;
    }

    const thirdParty = optionsRaw.includes('third-party') || optionsRaw.includes('3p');
    const existing = entries.get(domain);
    // Broaden from third-party-only to all if an unqualified rule also exists
    if (!existing) {
      entries.set(domain, { thirdParty });
    } else if (existing.thirdParty && !thirdParty) {
      entries.set(domain, { thirdParty: false });
    }
  }

  return entries;
}

/**
 * Build a valid MV3 declarativeNetRequest block rule for a domain.
 */
export function buildDnrBlockRule(id, domain, { priority = 1, thirdParty = false, resourceTypes = DEFAULT_BLOCK_RESOURCE_TYPES } = {}) {
  const condition = {
    urlFilter: `||${domain}^`,
    isUrlFilterCaseSensitive: false,
    resourceTypes
  };
  if (thirdParty) {
    condition.domainType = 'thirdParty';
  }
  return {
    id,
    priority,
    action: { type: 'block' },
    condition
  };
}

/**
 * Build a valid MV3 declarativeNetRequest allow rule for pausing protection on a site.
 */
export function buildDnrAllowRule(id, domain, priority = 100) {
  return {
    id,
    priority,
    action: { type: 'allow' },
    condition: {
      initiatorDomains: [domain]
    }
  };
}

/**
 * Deduplicate and sanitize an array of domain strings.
 */
export function sanitizeDomainList(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  for (const item of list) {
    const d = normalizeDomain(item);
    if (d) seen.add(d);
  }
  return Array.from(seen).sort();
}

/**
 * Deep-merge saved settings over defaults so new keys always exist after updates.
 */
export function mergeSettings(defaults, saved) {
  const base = saved && typeof saved === 'object' ? saved : {};
  const rulesets = { ...defaults.rulesets, ...(base.rulesets && typeof base.rulesets === 'object' ? base.rulesets : {}) };
  const customSelectors = {};
  if (base.customSelectors && typeof base.customSelectors === 'object') {
    for (const [host, selectors] of Object.entries(base.customSelectors)) {
      const normalized = normalizeDomain(host);
      if (!normalized || !Array.isArray(selectors)) continue;
      const valid = Array.from(new Set(selectors.filter(isValidCssSelector).map((s) => s.trim())));
      if (valid.length > 0) {
        customSelectors[normalized] = valid;
      }
    }
  }

  return {
    enabled: typeof base.enabled === 'boolean' ? base.enabled : defaults.enabled,
    youtubeEnabled: typeof base.youtubeEnabled === 'boolean' ? base.youtubeEnabled : defaults.youtubeEnabled,
    youtubeFastForward: typeof base.youtubeFastForward === 'boolean' ? base.youtubeFastForward : defaults.youtubeFastForward,
    youtubeHideAnnotations: typeof base.youtubeHideAnnotations === 'boolean' ? base.youtubeHideAnnotations : defaults.youtubeHideAnnotations,
    cosmeticEnabled: typeof base.cosmeticEnabled === 'boolean' ? base.cosmeticEnabled : defaults.cosmeticEnabled,
    debugMode: typeof base.debugMode === 'boolean' ? base.debugMode : defaults.debugMode,
    autoUpdateEnabled: typeof base.autoUpdateEnabled === 'boolean' ? base.autoUpdateEnabled : defaults.autoUpdateEnabled,
    rulesets,
    allowlist: sanitizeDomainList(base.allowlist),
    customBlockedDomains: sanitizeDomainList(base.customBlockedDomains),
    customSelectors,
    youtubeConfigOverride: base.youtubeConfigOverride && typeof base.youtubeConfigOverride === 'object'
      ? base.youtubeConfigOverride
      : null
  };
}

/**
 * Compare two dotted semantic version strings (e.g. "1.3.0" vs "1.2.9").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareVersions(a, b) {
  const parse = (v) => String(v || '0').trim().replace(/^v/i, '').split('.').map((n) => {
    const num = Number.parseInt(n, 10);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  });
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Strictly sanitize a fetched cosmetic selector array so untrusted/malformed data
 * cannot inject style blocks or unbounded CSS.
 */
export function sanitizeCosmeticSelectors(list, maxCount = 500) {
  if (!Array.isArray(list)) return null;
  const valid = [];
  const seen = new Set();
  for (const item of list) {
    if (!isValidCssSelector(item)) continue;
    const trimmed = item.trim();
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      valid.push(trimmed);
    }
    if (valid.length >= maxCount) break;
  }
  return valid.length > 0 ? valid : null;
}

const YT_SELECTOR_ARRAY_KEYS = [
  'playerSelectors',
  'adIndicatorSelectors',
  'skipButtonSelectors',
  'overlayCloseSelectors',
  'hideSelectors',
  'annotationSelectors'
];

/**
 * Strictly sanitize a fetched YouTube config JSON object (data only, zero code).
 */
export function sanitizeYouTubeConfig(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const out = {};

  for (const key of YT_SELECTOR_ARRAY_KEYS) {
    if (Array.isArray(obj[key])) {
      const cleaned = sanitizeCosmeticSelectors(obj[key], 150);
      if (cleaned) out[key] = cleaned;
    }
  }

  if (Array.isArray(obj.adShowingClasses)) {
    const classes = obj.adShowingClasses
      .filter((c) => typeof c === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(c.trim()))
      .map((c) => c.trim())
      .slice(0, 20);
    if (classes.length > 0) out.adShowingClasses = classes;
  }

  if (Number.isFinite(obj.fastForwardPlaybackRate)) {
    out.fastForwardPlaybackRate = Math.max(1, Math.min(16, Number(obj.fastForwardPlaybackRate)));
  }

  return Object.keys(out).length > 0 ? out : null;
}
