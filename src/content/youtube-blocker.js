(() => {
  // Runs in MAIN world at document_start on YouTube pages.
  // Strips ad placement metadata from player responses BEFORE ads are queued.
  if (window.__adsDndYtMainLoaded) return;
  window.__adsDndYtMainLoaded = true;

  const AD_KEYS = [
    'adPlacements',
    'playerAds',
    'adSlots',
    'adBreakHeartbeatParams',
    'adBreakParams'
  ];

  function isEnabled() {
    const flag = document.documentElement?.getAttribute('data-adsdnd-yt');
    return flag !== 'off';
  }

  function stripAds(obj) {
    if (!obj || typeof obj !== 'object' || !isEnabled()) return obj;
    let stripped = false;

    for (const key of AD_KEYS) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        if (Array.isArray(obj[key])) {
          if (obj[key].length > 0) stripped = true;
          obj[key] = [];
        } else if (obj[key] != null) {
          stripped = true;
          delete obj[key];
        }
      }
    }

    // Handle nested playerResponse shapes (recursive call posts its own message if it strips)
    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      stripAds(obj.playerResponse);
    }
    if (obj.onResponseReceivedEndpoints && Array.isArray(obj.onResponseReceivedEndpoints)) {
      for (const ep of obj.onResponseReceivedEndpoints) {
        const items = ep?.appendContinuationItemsAction?.continuationItems;
        if (Array.isArray(items)) {
          const filtered = items.filter((item) => !item?.adSlotRenderer);
          if (filtered.length !== items.length) {
            ep.appendContinuationItemsAction.continuationItems = filtered;
            stripped = true;
          }
        }
      }
    }

    if (stripped) {
      try {
        window.postMessage({ source: 'adsdnd-yt-main', type: 'AD_PAYLOAD_STRIPPED' }, location.origin);
      } catch {
        // Ignore postMessage failures in sandboxed frames
      }
    }

    return obj;
  }

  // 1. Trap initial player response assignment on window
  try {
    let initialVal = window.ytInitialPlayerResponse;
    if (initialVal && typeof initialVal === 'object') {
      stripAds(initialVal);
    }
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: true,
      get() {
        return initialVal;
      },
      set(val) {
        initialVal = val && typeof val === 'object' ? stripAds(val) : val;
      }
    });
  } catch {
    // Property may already be non-configurable in some frames
  }

  // 2. Patch JSON.parse to clean player payloads delivered via scripts/XHR
  const origParse = JSON.parse;
  JSON.parse = function patchedJsonParse(text, reviver) {
    const result = origParse.call(this, text, reviver);
    if (
      result &&
      typeof result === 'object' &&
      (
        'adPlacements' in result ||
        'playerAds' in result ||
        'adSlots' in result ||
        'adBreakParams' in result ||
        'adBreakHeartbeatParams' in result ||
        'playerResponse' in result ||
        'onResponseReceivedEndpoints' in result
      )
    ) {
      stripAds(result);
    }
    return result;
  };

  // 3. Patch Response.prototype.json for fetch('/youtubei/v1/player') calls
  if (typeof Response === 'function' && Response.prototype?.json) {
    const origJson = Response.prototype.json;
    Response.prototype.json = function patchedResponseJson() {
      const url = typeof this.url === 'string' ? this.url : '';
      const shouldInspect =
        !url ||
        url.includes('/youtubei/v1/player') ||
        url.includes('/youtubei/v1/next') ||
        url.includes('/youtubei/v1/browse') ||
        url.includes('/youtubei/v1/reel/');

      if (!shouldInspect || !isEnabled()) {
        return origJson.apply(this, arguments);
      }

      return origJson.apply(this, arguments).then((data) => stripAds(data));
    };
  }
})();
