(() => {
  const ext = globalThis.browser ?? globalThis.chrome;
  const STYLE_ID = 'adsdnd-youtube-style';
  const ANNOTATION_STYLE_ID = 'adsdnd-youtube-annotations';
  const STORAGE_KEY = 'adsdnd_settings';
  const UPDATES_KEY = 'adsdnd_updates';

  const FALLBACK_CONFIG = {
    playerSelectors: ['#movie_player', '.html5-video-player'],
    adShowingClasses: ['ad-showing', 'ad-interrupting'],
    adIndicatorSelectors: [
      '.ytp-ad-player-overlay-layout',
      '.ytp-ad-player-overlay',
      '.ytp-ad-badge',
      '.ytp-ad-simple-ad-badge',
      '.ytp-ad-preview-container',
      '.ytp-ad-skip-button-container',
      '.ytp-ad-skip-button-slot',
      '.ytp-skip-ad-button',
      '.ytp-ad-visit-advertiser-button',
      '.ytp-ad-player-overlay-layout__ad-info-container',
      '.ytp-ad-player-overlay-layout__skip-or-preview-container'
    ],
    skipButtonSelectors: [
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-ad-skip-button-slot button',
      '.ytp-ad-skip-button-container button',
      '.ytp-ad-player-overlay-layout__skip-or-preview-container button',
      "[id^='skip-button:'] button",
      "[id^='skip-button:']",
      'button.ytp-skip-ad-button',
      "button[aria-label^='Skip' i]",
      '.videoAdUiSkipButton'
    ],
    overlayCloseSelectors: ['.ytp-ad-overlay-close-button'],
    hideSelectors: [
      'ytd-ad-slot-renderer',
      'ytd-in-feed-ad-layout-renderer',
      '#masthead-ad',
      '#player-ads',
      '.ytp-ad-overlay-container',
      '.ytp-ad-player-overlay-layout__player-card-container'
    ],
    annotationSelectors: ['.ytp-cards-teaser', '.ytp-ce-element'],
    fastForwardPlaybackRate: 16
  };

  let config = FALLBACK_CONFIG;
  let remoteConfig = null;
  let settings = {
    enabled: true,
    youtubeEnabled: true,
    youtubeFastForward: true,
    youtubeHideAnnotations: false,
    allowlist: [],
    youtubeConfigOverride: null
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
    if (settings.enabled === false || settings.youtubeEnabled === false) return false;
    const host = normalizeHost(location.hostname);
    return !isAllowlisted(host, settings.allowlist);
  }

  function syncMainWorldFlag() {
    try {
      document.documentElement?.setAttribute('data-adsdnd-yt', isActive() ? 'on' : 'off');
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
      el.setAttribute('data-adsdnd', 'youtube');
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = `${valid.join(',\n')} { display: none !important; }`;
  }

  function removeStyles() {
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ANNOTATION_STYLE_ID)?.remove();
  }

  function applyStyles() {
    syncMainWorldFlag();
    if (!isActive()) {
      removeStyles();
      return;
    }
    setStyle(STYLE_ID, config.hideSelectors);
    if (settings.youtubeHideAnnotations) {
      setStyle(ANNOTATION_STYLE_ID, config.annotationSelectors);
    } else {
      document.getElementById(ANNOTATION_STYLE_ID)?.remove();
    }
  }

  function reportAdHandled(reason) {
    const now = Date.now();
    const key = `${reason}:${location.pathname}${location.search}`;
    if (key === lastReportedAdKey && now - lastReportedAt < 2500) return;
    lastReportedAdKey = key;
    lastReportedAt = now;
    try {
      ext.runtime.sendMessage({
        type: 'REPORT_YOUTUBE_AD',
        reason,
        detail: location.hostname
      });
    } catch {
      // Ignore context invalidation
    }
  }

  function getActivePlayers() {
    const seen = new Set();
    const players = [];
    for (const sel of config.playerSelectors || []) {
      for (const el of document.querySelectorAll(sel)) {
        if (!seen.has(el)) {
          seen.add(el);
          players.push(el);
        }
      }
    }
    return players;
  }

  function isProgressBarYellow(player) {
    const bar = player.querySelector('.ytp-play-progress');
    if (!bar) return false;
    const bg = window.getComputedStyle(bar).backgroundColor || '';
    const match = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (!match) return false;
    const r = Number(match[1]);
    const g = Number(match[2]);
    const b = Number(match[3]);
    // YouTube ad progress bar is yellow (#ffcc00); regular playback is red/pink
    return r >= 220 && g >= 170 && b <= 80;
  }

  function isAdPlayingInPlayer(player) {
    // 1. Classic player classes
    if ((config.adShowingClasses || []).some((cls) => player.classList.contains(cls))) {
      return true;
    }

    // 2. Visible YouTube 2025/2026 ad overlay, badge, or skip container inside the player
    for (const sel of config.adIndicatorSelectors || []) {
      try {
        const el = player.querySelector(sel);
        if (el && isElementVisible(el)) {
          return true;
        }
      } catch {
        // Ignore invalid override selector
      }
    }

    // 3. Fallback: ad yellow scrubber bar
    if (isProgressBarYellow(player)) {
      return true;
    }

    return false;
  }

  function triggerRealClick(el) {
    const rect = el.getBoundingClientRect();
    const opts = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2
    };
    try {
      el.dispatchEvent(new PointerEvent('pointerdown', opts));
      el.dispatchEvent(new MouseEvent('mousedown', opts));
      el.dispatchEvent(new PointerEvent('pointerup', opts));
      el.dispatchEvent(new MouseEvent('mouseup', opts));
    } catch {
      // Fallback to native click
    }
    el.click();
  }

  function findVisibleSkipButton(player) {
    for (const sel of config.skipButtonSelectors || []) {
      try {
        const nodes = player.querySelectorAll(sel);
        for (const btn of nodes) {
          if (btn instanceof HTMLElement && !btn.disabled && isElementVisible(btn)) {
            return btn;
          }
        }
      } catch {
        // Ignore invalid override selector
      }
    }

    // Text-based fallback scoped strictly to player buttons during active ad state.
    // Check textContent and aria-label separately so combined strings like "Skip Skip ad" still match.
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

    // 1. Close overlay ad popups if rendered
    for (const sel of config.overlayCloseSelectors || []) {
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

      // 2. Try clicking visible skip button immediately with full pointer/mouse sequence
      const skipBtn = findVisibleSkipButton(player);
      if (skipBtn) {
        triggerRealClick(skipBtn);
        reportAdHandled('ad_skipped');
      } else if (settings.youtubeFastForward !== false && video) {
        // 3. Mute, speed up, and seek to end during countdown & unskippable ads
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
        if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
          try {
            video.currentTime = video.duration;
          } catch {
            // Ignore seek restrictions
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
      }, 30);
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
      const url = ext.runtime.getURL('rules/youtube_config.json');
      const res = await fetch(url);
      const json = await res.json();
      if (json && typeof json === 'object') {
        base = { ...FALLBACK_CONFIG, ...json };
      }
    } catch {
      base = FALLBACK_CONFIG;
    }

    // Precedence: bundled defaults -> remote selector updates -> user manual override
    const withRemote = remoteConfig && typeof remoteConfig === 'object'
      ? { ...base, ...remoteConfig }
      : base;

    if (settings.youtubeConfigOverride && typeof settings.youtubeConfigOverride === 'object') {
      config = { ...withRemote, ...settings.youtubeConfigOverride };
    } else {
      config = withRemote;
    }
  }

  async function init() {
    try {
      const data = await ext.storage.local.get([STORAGE_KEY, UPDATES_KEY]);
      if (data[STORAGE_KEY]) {
        settings = { ...settings, ...data[STORAGE_KEY] };
      }
      if (data[UPDATES_KEY]?.remoteYouTubeConfig && typeof data[UPDATES_KEY].remoteYouTubeConfig === 'object') {
        remoteConfig = data[UPDATES_KEY].remoteYouTubeConfig;
      }
    } catch {
      // Proceed with defaults
    }

    syncMainWorldFlag();
    await loadConfig();
    applyStyles();
    startObserver();
    handleAdState();

    // Fast backup check while on YouTube so late-mounted ads are caught quickly
    setInterval(handleAdState, 200);
  }

  // Listen for MAIN-world payload strip telemetry (strictly local badge counter)
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.origin !== location.origin) return;
    if (event.data?.source === 'adsdnd-yt-main' && event.data?.type === 'AD_PAYLOAD_STRIPPED') {
      reportAdHandled('player_response_stripped');
    }
  });

  if (ext.storage?.onChanged) {
    ext.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEY]) {
        settings = { ...settings, ...(changes[STORAGE_KEY].newValue || {}) };
      }
      if (changes[UPDATES_KEY]) {
        const nextUpdates = changes[UPDATES_KEY].newValue;
        remoteConfig = nextUpdates?.remoteYouTubeConfig && typeof nextUpdates.remoteYouTubeConfig === 'object'
          ? nextUpdates.remoteYouTubeConfig
          : null;
      }
      if (changes[STORAGE_KEY] || changes[UPDATES_KEY]) {
        await loadConfig();
        applyStyles();
        handleAdState();
      }
    });
  }

  document.addEventListener('yt-navigate-finish', () => {
    applyStyles();
    handleAdState();
  });

  init();
})();
