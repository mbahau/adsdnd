(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const STYLE_ID = 'adsdnd-cosmetic-style';
  const STORAGE_KEY = 'adsdnd_settings';
  const UPDATES_KEY = 'adsdnd_updates';

  function normalizeHost(hostname) {
    return (hostname || '').toLowerCase().replace(/^www\./, '').replace(/\.+$/, '');
  }

  function isAllowlisted(host, allowlist) {
    if (!host || !Array.isArray(allowlist)) return false;
    return allowlist.some((entry) => {
      const allowed = normalizeHost(entry);
      return allowed && (host === allowed || host.endsWith(`.${allowed}`));
    });
  }

  function isSafeSelector(selector) {
    if (typeof selector !== 'string') return false;
    const trimmed = selector.trim();
    return trimmed.length > 0 && trimmed.length <= 500 && !/[{};<]/.test(trimmed) && !/\/\*|\*\//.test(trimmed);
  }

  function removeStyle() {
    const existing = document.getElementById(STYLE_ID);
    if (existing) existing.remove();
  }

  function injectSelectors(selectors) {
    const valid = Array.from(new Set(selectors.filter(isSafeSelector).map((s) => s.trim())));
    if (valid.length === 0) {
      removeStyle();
      return;
    }

    // Group rules to keep stylesheet compact and fast
    const css = `${valid.join(',\n')} { display: none !important; visibility: hidden !important; }`;
    let style = document.getElementById(STYLE_ID);
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      style.setAttribute('data-adsdnd', 'cosmetic');
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = css;
  }

  let genericSelectorsCache = null;

  async function loadGenericSelectors() {
    if (genericSelectorsCache) return genericSelectorsCache;
    try {
      const url = ext.runtime.getURL('rules/cosmetic_selectors.json');
      const res = await fetch(url);
      const data = await res.json();
      genericSelectorsCache = Array.isArray(data?.selectors) ? data.selectors : [];
    } catch {
      genericSelectorsCache = [];
    }
    return genericSelectorsCache;
  }

  function getCustomSelectorsForHost(host, customSelectors) {
    if (!customSelectors || typeof customSelectors !== 'object') return [];
    const results = [];
    for (const [domain, list] of Object.entries(customSelectors)) {
      const norm = normalizeHost(domain);
      if (norm && (host === norm || host.endsWith(`.${norm}`)) && Array.isArray(list)) {
        results.push(...list);
      }
    }
    return results;
  }

  async function applyCosmeticRules() {
    try {
      const data = await ext.storage.local.get([STORAGE_KEY, UPDATES_KEY]);
      const settings = data[STORAGE_KEY] || { enabled: true, cosmeticEnabled: true, allowlist: [], customSelectors: {} };
      const remoteSelectors = Array.isArray(data[UPDATES_KEY]?.remoteCosmeticSelectors)
        ? data[UPDATES_KEY].remoteCosmeticSelectors
        : [];
      const host = normalizeHost(location.hostname);

      if (settings.enabled === false || settings.cosmeticEnabled === false || isAllowlisted(host, settings.allowlist)) {
        removeStyle();
        return;
      }

      const [generic, custom] = await Promise.all([
        loadGenericSelectors(),
        Promise.resolve(getCustomSelectorsForHost(host, settings.customSelectors))
      ]);

      injectSelectors([...generic, ...remoteSelectors, ...custom]);
    } catch {
      // Ignore context invalidation after extension reload
    }
  }

  applyCosmeticRules();

  if (ext.storage?.onChanged) {
    ext.storage.onChanged.addListener((changes, areaName) => {
      if (areaName === 'local' && (changes[STORAGE_KEY] || changes[UPDATES_KEY])) {
        applyCosmeticRules();
      }
    });
  }
})();
