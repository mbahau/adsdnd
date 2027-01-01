(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const STYLE_ID = 'adsdnd-hotstar-style';
  const STORAGE_KEY = 'adsdnd_settings';
  const UPDATES_KEY = 'adsdnd_updates';

  const FALLBACK_CONFIG = {
    playerSelectors: [
      "[data-testid='player-container']",
      "[data-testid='web-player']",
      "[data-testid='shaka-player']",
      '.player-container',
      '.shaka-video-container'
    ],
    adIndicatorSelectors: [
      "[data-testid='ad-badge']",
      "[data-testid='ad-label']",
      "[data-testid='ad-timer']",
      "[data-testid='ad-countdown']",
      "[data-testid='ad-overlay']",
      "[data-testid='ad-cta']",
      "[data-testid='skip-ad']",
      "[data-testid='skip-ad-button']",
      "[data-testid*='ad-indicator' i]",
      "[data-testid*='ad-pod' i]",
      "[data-testid*='ad-break' i]",
      "[class*='ad-badge' i]",
      "[class*='ad-timer' i]",
      "[class*='ad-countdown' i]",
      "[class*='ad-indicator' i]",
      "[class*='adOverlay' i]",
      "[class*='ad-overlay' i]"
    ],
    skipButtonSelectors: [
      "[data-testid='skip-ad-button']",
      "[data-testid='skip-ad']",
      "[data-testid*='skip-ad' i] button",
      "[data-testid*='skip-ad' i]",
      "button[aria-label*='skip ad' i]",
      "button[aria-label^='Skip' i]",
      "[class*='skip-ad' i] button",
      "button[class*='skip-ad' i]"
    ],
    overlayCloseSelectors: [
      "[data-testid='ad-close-button']",
      "[data-testid*='ad-close' i]",
      "button[aria-label*='close ad' i]"
    ],
    hideSelectors: [
      "div[data-testid^='bbtype-video']",
      "div[data-testid^='bbtype-image']",
      "[data-testid='companion-ad']",
      "[data-testid*='companion-ad' i]",
      "[data-testid*='billboard-ad' i]",
      "[data-testid*='display-ad' i]",
      "[data-testid*='banner-ad' i]",
      "[data-testid='ad-banner']",
      "[data-testid='ad-container']",
      "[data-testid='ad-slot']",
      '.ad-banner',
      '.companion-ad'
    ],
    fastForwardPlaybackRate: 16
  };

  let config = FALLBACK_CONFIG;
  let settings = {
    enabled: true,
    youtubeFastForward: true,
    allowlist: []
  };

  let observer = null;
  let checkTimer = null;
  let boundVideo = null;
  let savedVideoState = null; // { video, muted, playbackRate }
  let lastReportedAdKey = '';
  let lastReportedAt = 0;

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

  function isActive() {
    if (settings.enabled === false) return false;
    const host = normalizeHost(location.hostname);
    return !isAllowlisted(host, settings.allowlist);
  }

  function syncMainWorldFlag() {
    try {
      document.documentElement?.setAttribute('data-adsdnd-hotstar', isActive() ? 'on' : 'off');
    } catch {
      // Ignore if documentElement not ready
    }
  }

  function isSafeSelector(selector) {
    if (typeof selector !== 'string') return false;
    const trimmed = selector.trim();
    return trimmed.length > 0 && trimmed.length <= 500 && !/[{};<]/.test(trimmed) && !/\/\*|\*\//.test(trimmed);
  }

  function isElementVisible(el) {
    if (!(el instanceof Element)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  function setStyle(id, selectors) {
    const valid = Array.isArray(selectors) ? selectors.filter(isSafeSelector) : [];
    if (valid.length === 0) {
      document.getElementById(id)?.remove();
      return;
    }
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      el.setAttribute('data-adsdnd', 'hotstar');
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = `${valid.join(',\n')} { display: none !important; visibility: hidden !important; }`;
  }

  function applyStyles() {
    syncMainWorldFlag();
    if (!isActive()) {
      document.getElementById(STYLE_ID)?.remove();
      return;
    }
    setStyle(STYLE_ID, config.hideSelectors);
  }

  function reportAdHandled(reason) {
    const now = Date.now();
    if (reason === lastReportedAdKey && now - lastReportedAt < 3000) return;
    lastReportedAdKey = reason;
    lastReportedAt = now;
    try {
      ext.runtime.sendMessage({
        type: 'REPORT_HOTSTAR_AD',
        reason,
        detail: normalizeHost(location.hostname)
      });
    } catch {
      // Ignore context invalidation after extension reload
    }
  }

  function triggerRealClick(el) {
    if (!(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    const clientX = rect.left + rect.width / 2;
    const clientY = rect.top + rect.height / 2;
    const opts = { bubbles: true, cancelable: true, view: window, clientX, clientY };
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      try {
        const EventCtor = type.startsWith('pointer') && typeof PointerEvent === 'function'
          ? PointerEvent
          : MouseEvent;
        el.dispatchEvent(new EventCtor(type, opts));
      } catch {
        // Fallback to native click below
      }
    }
    try {
      el.click();
    } catch {
      // Ignore
    }
    return true;
  }

  function getActivePlayers() {
    const seen = new Set();
    const players = [];
    for (const sel of config.playerSelectors || []) {
      if (!isSafeSelector(sel)) continue;
      for (const el of document.querySelectorAll(sel)) {
        if (!seen.has(el) && el.querySelector('video')) {
          seen.add(el);
          players.push(el);
        }
      }
    }
    // Fallback: locate container of any visible <video> element
    if (players.length === 0) {
      for (const video of document.querySelectorAll('video')) {
        const container = video.parentElement || document.body;
        if (container && !seen.has(container)) {
          seen.add(container);
          players.push(container);
        }
      }
    }
    return players;
  }

  function isAdTextBadge(text) {
    const trimmed = (text || '').trim();
    if (!trimmed || trimmed.length > 32) return false;
    return /^(?:ad|ads)(?:\s+(?:\d+\s*(?:of|\/)\s*\d+|\d+\s*s(?:ec)?|·|\||:))?$/i.test(trimmed) ||
      /^ad\s+ends?\s+in\s+\d+/i.test(trimmed) ||
      /^skip\s+ad/i.test(trimmed);
  }

  function isAdPlayingInPlayer(player) {
    for (const sel of config.adIndicatorSelectors || []) {
      if (!isSafeSelector(sel)) continue;
      for (const el of player.querySelectorAll(sel)) {
        if (isElementVisible(el)) return true;
      }
    }

    // Fallback: check small visible badge/span elements inside the player overlay
    const badges = player.querySelectorAll('span, div, p, button');
    for (const el of badges) {
      if (el.children.length > 0) continue;
      if (!isElementVisible(el)) continue;
      if (isAdTextBadge(el.textContent)) return true;
    }

    return false;
  }

  function findVisibleSkipButton(player) {
    for (const sel of config.skipButtonSelectors || []) {
      if (!isSafeSelector(sel)) continue;
      for (const el of player.querySelectorAll(sel)) {
        if (el instanceof HTMLElement && !el.disabled && isElementVisible(el)) {
          return el;
        }
      }
    }

    for (const btn of player.querySelectorAll('button')) {
      if (!(btn instanceof HTMLElement) || btn.disabled || !isElementVisible(btn)) continue;
      const text = (btn.textContent || '').trim();
      const aria = (btn.getAttribute('aria-label') || '').trim();
      if (/^skip(\s+ad|\s+ads)?$/i.test(text) || /^skip(\s+ad|\s+ads)?$/i.test(aria)) {
        return btn;
      }
    }

    return null;
  }

  function restoreVideoState(video) {
    if (!savedVideoState) return;
    if (video && savedVideoState.video && video !== savedVideoState.video) return;
    const target = video || savedVideoState.video;
    if (!target) {
      savedVideoState = null;
      return;
    }
    try {
      target.muted = savedVideoState.muted;
      target.playbackRate = savedVideoState.playbackRate;
    } catch {
      // Video element may have been replaced
    }
    savedVideoState = null;
  }

  function bindVideoListeners(video) {
    if (!video || video === boundVideo) return;
    boundVideo = video;
    for (const evt of ['loadedmetadata', 'durationchange', 'playing']) {
      video.addEventListener(evt, handleAdState, { passive: true });
    }
  }

  function handleAdState() {
    if (!isActive()) {
      const video = document.querySelector('video');
      restoreVideoState(video);
      return;
    }

    for (const sel of config.overlayCloseSelectors || []) {
      if (!isSafeSelector(sel)) continue;
      const closeBtn = document.querySelector(sel);
      if (closeBtn instanceof HTMLElement && isElementVisible(closeBtn)) {
        triggerRealClick(closeBtn);
        reportAdHandled('overlay_closed');
      }
    }

    const players = getActivePlayers();
    if (players.length === 0) return;

    let handledAnyAd = false;

    for (const player of players) {
      const video = player.querySelector('video');
      if (video) bindVideoListeners(video);

      const adActive = isAdPlayingInPlayer(player);
      if (!adActive) {
        if (!handledAnyAd) restoreVideoState(video);
        continue;
      }

      handledAnyAd = true;

      const skipBtn = findVisibleSkipButton(player);
      if (skipBtn) {
        triggerRealClick(skipBtn);
        reportAdHandled('ad_skipped');
      } else if (settings.youtubeFastForward !== false && video) {
        // Mute & fast-forward ONLY — never seek to video.duration on Hotstar movies/SSAI
        // so we never accidentally jump to the end of the movie.
        if (!savedVideoState || savedVideoState.video !== video) {
          savedVideoState = {
            video,
            muted: video.muted,
            playbackRate: video.playbackRate || 1
          };
        }
        video.muted = true;
        const rate = Number(config.fastForwardPlaybackRate) > 1
          ? Math.min(Number(config.fastForwardPlaybackRate), 16)
          : 16;
        if (video.playbackRate !== rate) {
          try {
            video.playbackRate = rate;
          } catch {
            // Browser may clamp rate
          }
        }
        reportAdHandled('ad_fast_forwarded');
      }
    }
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (checkTimer) return;
      checkTimer = setTimeout(() => {
        checkTimer = null;
        handleAdState();
      }, 40);
    });

    const target = document.documentElement;
    if (target) {
      observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'hidden']
      });
    }
  }

  async function loadConfig() {
    let base = FALLBACK_CONFIG;
    try {
      const url = ext.runtime.getURL('rules/hotstar_config.json');
      const res = await fetch(url);
      const json = await res.json();
      if (json && typeof json === 'object') {
        base = { ...FALLBACK_CONFIG, ...json };
      }
    } catch {
      base = FALLBACK_CONFIG;
    }
    config = base;
  }

  async function init() {
    try {
      const data = await ext.storage.local.get([STORAGE_KEY, UPDATES_KEY]);
      if (data[STORAGE_KEY]) {
        settings = { ...settings, ...data[STORAGE_KEY] };
      }
    } catch {
      // Proceed with defaults
    }

    syncMainWorldFlag();
    await loadConfig();
    applyStyles();
    startObserver();
    handleAdState();

    setInterval(handleAdState, 250);
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.source === 'adsdnd-hotstar-main' && event.data?.type === 'AD_PAYLOAD_STRIPPED') {
      reportAdHandled('intervention_payload_stripped');
    }
  });

  if (ext.storage?.onChanged) {
    ext.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEY]) {
        settings = { ...settings, ...(changes[STORAGE_KEY].newValue || {}) };
        applyStyles();
        handleAdState();
      }
    });
  }

  init();
})();
