(() => {
  // Runs in MAIN world at document_start on JioHotstar / Hotstar pages.
  // Strips ad intervention metadata from player/BFF JSON payloads BEFORE ads are queued.
  if (window.__adsDndHotstarMainLoaded) return;
  window.__adsDndHotstarMainLoaded = true;

  const INTERVENTION_AD_KEYS = [
    'interventions',
    'preroll',
    'midroll',
    'ad_breaks',
    'adBreaks',
    'ad_break',
    'ad_cue',
    'ad_cues',
    'ad_placements',
    'adPlacements'
  ];

  const META_AD_KEYS = [
    'preroll',
    'midroll',
    'ad_break',
    'adBreaks',
    'ad_breaks',
    'ad_cue',
    'ad_cues'
  ];

  const STRING_GUARD_REGEX = /intervention_data|preroll|midroll|ad_break|adBreaks|ad_cue|ad_placements/;
  const MAX_DEPTH = 14;

  function isEnabled() {
    const flag = document.documentElement?.getAttribute('data-adsdnd-hotstar');
    return flag !== 'off';
  }

  function clearAdField(obj, key) {
    if (!obj || typeof obj !== 'object') return false;
    if (!Object.prototype.hasOwnProperty.call(obj, key)) return false;

    const val = obj[key];
    if (Array.isArray(val)) {
      if (val.length > 0) {
        obj[key] = [];
        return true;
      }
      return false;
    }
    if (val != null) {
      delete obj[key];
      return true;
    }
    return false;
  }

  function stripInterventionData(data) {
    if (!data || typeof data !== 'object') return false;
    let stripped = false;

    for (const key of INTERVENTION_AD_KEYS) {
      if (clearAdField(data, key)) stripped = true;
    }

    if (data.meta && typeof data.meta === 'object') {
      for (const key of META_AD_KEYS) {
        if (clearAdField(data.meta, key)) stripped = true;
      }
    }

    if (Array.isArray(data.sources)) {
      for (const source of data.sources) {
        if (source && typeof source === 'object' && source.meta && typeof source.meta === 'object') {
          for (const key of META_AD_KEYS) {
            if (clearAdField(source.meta, key)) stripped = true;
          }
        }
      }
    }

    return stripped;
  }

  function walkAndStrip(node, seen, depth) {
    if (!node || typeof node !== 'object' || depth > MAX_DEPTH || seen.has(node)) {
      return false;
    }
    seen.add(node);

    let stripped = false;

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) {
        if (walkAndStrip(node[i], seen, depth + 1)) stripped = true;
      }
      return stripped;
    }

    if (Object.prototype.hasOwnProperty.call(node, 'intervention_data')) {
      const iv = node.intervention_data;
      if (iv && typeof iv === 'object') {
        if (stripInterventionData(iv)) stripped = true;
      }
    }

    const keys = Object.keys(node);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key === 'intervention_data' || key === 'media_asset' || key === 'drm' || key === 'subtitles') {
        continue;
      }
      const val = node[key];
      if (val && typeof val === 'object') {
        if (walkAndStrip(val, seen, depth + 1)) stripped = true;
      }
    }

    return stripped;
  }

  function notifyStripped() {
    try {
      window.postMessage({ source: 'adsdnd-hotstar-main', type: 'AD_PAYLOAD_STRIPPED' }, location.origin);
    } catch {
      // Ignore postMessage failures in sandboxed frames
    }
  }

  function stripHotstarAds(obj) {
    if (!obj || typeof obj !== 'object' || !isEnabled()) return obj;
    const stripped = walkAndStrip(obj, new WeakSet(), 0);
    if (stripped) notifyStripped();
    return obj;
  }

  // 1. Trap Next.js initial SSR payload on window.__NEXT_DATA__
  try {
    let initialVal = window.__NEXT_DATA__;
    if (initialVal && typeof initialVal === 'object') {
      stripHotstarAds(initialVal);
    }
    Object.defineProperty(window, '__NEXT_DATA__', {
      configurable: true,
      enumerable: true,
      get() {
        return initialVal;
      },
      set(val) {
        initialVal = val && typeof val === 'object' ? stripHotstarAds(val) : val;
      }
    });
  } catch {
    // Property may already be non-configurable in some frames
  }

  // 2. Patch JSON.parse with a fast string guard before walking payloads
  const origParse = JSON.parse;
  JSON.parse = function patchedJsonParse(text, reviver) {
    const result = origParse.call(this, text, reviver);
    if (
      typeof text === 'string' &&
      STRING_GUARD_REGEX.test(text) &&
      result &&
      typeof result === 'object' &&
      isEnabled()
    ) {
      stripHotstarAds(result);
    }
    return result;
  };

  // 3. Patch Response.prototype.json for fetch() player/BFF calls
  if (typeof Response === 'function' && Response.prototype?.json) {
    const origJson = Response.prototype.json;
    Response.prototype.json = function patchedResponseJson() {
      const url = typeof this.url === 'string' ? this.url : '';
      const shouldInspect =
        !url ||
        /\/(api|v\d+|bff|watch|player|play|spaces|intervention)/i.test(url);

      if (!shouldInspect || !isEnabled()) {
        return origJson.apply(this, arguments);
      }

      return origJson.apply(this, arguments).then((data) => stripHotstarAds(data));
    };
  }
})();
