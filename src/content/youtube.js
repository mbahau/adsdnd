(() => {
  const STYLE_ID = 'cleanshield-youtube-style';
  const ANNOTATION_STYLE_ID = 'cleanshield-youtube-annotations';
  const STORAGE_KEY = 'cleanshield_settings';

  const FALLBACK_CONFIG = {
    playerSelectors: ['#movie_player', '.html5-video-player'],
    adShowingClasses: ['ad-showing', 'ad-interrupting'],
    skipButtonSelectors: [
      '.ytp-skip-ad-button',
      '.ytp-ad-skip-button',
      '.ytp-ad-skip-button-modern',
      '.ytp-ad-skip-button-slot button'
    ],
    overlayCloseSelectors: ['.ytp-ad-overlay-close-button'],
    hideSelectors: [
      'ytd-ad-slot-renderer',
      'ytd-in-feed-ad-layout-renderer',
      '#masthead-ad',
      '#player-ads',
      '.ytp-ad-overlay-container'
    ],
    annotationSelectors: ['.ytp-cards-teaser', '.ytp-ce-element'],
    fastForwardPlaybackRate: 16
  };

  let config = FALLBACK_CONFIG;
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
  let savedVideoState = null; // { muted, playbackRate }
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
    if (!settings.enabled || !settings.youtubeEnabled) return false;
    const host = normalizeHost(location.hostname);
    return !isAllowlisted(host, settings.allowlist);
  }

  function isSafeSelector(selector) {
    return typeof selector === 'string' && selector.trim().length > 0 && !/[{};<]/.test(selector) && !/\/\*|\*\//.test(selector);
  }

  function setStyle(id, selectors) {
    const valid = Array.isArray(selectors) ? selectors.filter(isSafeSelector) : [];
    if (valid.length === 0) {
      const old = document.getElementById(id);
      if (old) old.remove();
      return;
    }
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement('style');
      el.id = id;
      el.setAttribute('data-cleanshield', 'youtube');
      (document.head || document.documentElement).appendChild(el);
    }
    el.textContent = `${valid.join(',\n')} { display: none !important; }`;
  }

  function removeStyles() {
    document.getElementById(STYLE_ID)?.remove();
    document.getElementById(ANNOTATION_STYLE_ID)?.remove();
  }

  function applyStyles() {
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
    if (key === lastReportedAdKey && now - lastReportedAt < 3500) return;
    lastReportedAdKey = key;
    lastReportedAt = now;
    try {
      chrome.runtime.sendMessage({
        type: 'REPORT_YOUTUBE_AD',
        reason,
        detail: location.hostname
      });
    } catch {
      // Ignore context invalidation
    }
  }

  function getPlayer() {
    for (const sel of config.playerSelectors || []) {
      const el = document.querySelector(sel);
      if (el) return el;
    }
    return null;
  }

  function restoreVideoState(video) {
    if (!savedVideoState || !video) return;
    try {
      video.muted = savedVideoState.muted;
      video.playbackRate = savedVideoState.playbackRate;
    } catch {
      // Video element may have been replaced
    }
    savedVideoState = null;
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
      if (closeBtn instanceof HTMLElement && closeBtn.offsetParent !== null) {
        closeBtn.click();
        reportAdHandled('overlay_closed');
      }
    }

    const player = getPlayer();
    if (!player) return;

    const adActive = (config.adShowingClasses || []).some((cls) => player.classList.contains(cls));
    const video = player.querySelector('video');

    if (!adActive) {
      restoreVideoState(video);
      return;
    }

    // 2. Try clicking skip buttons immediately
    for (const sel of config.skipButtonSelectors || []) {
      const btn = player.querySelector(sel) || document.querySelector(sel);
      if (btn instanceof HTMLElement && !btn.disabled) {
        btn.click();
        reportAdHandled('ad_skipped');
        return;
      }
    }

    // 3. Fast-forward & mute unskippable video ads, preserving user preferences
    if (settings.youtubeFastForward && video) {
      if (!savedVideoState) {
        savedVideoState = {
          muted: video.muted,
          playbackRate: video.playbackRate || 1
        };
      }
      video.muted = true;
      const rate = Number(config.fastForwardPlaybackRate) > 1 ? Math.min(Number(config.fastForwardPlaybackRate), 16) : 16;
      if (video.playbackRate !== rate) {
        try {
          video.playbackRate = rate;
        } catch {
          // Some browsers clamp playback rate
        }
      }
      if (Number.isFinite(video.duration) && video.duration > 0 && video.currentTime < video.duration - 0.1) {
        try {
          video.currentTime = video.duration;
        } catch {
          // Ignore seek errors on live/protected streams
        }
      }
      reportAdHandled('ad_fast_forwarded');
    }
  }

  function startObserver() {
    if (observer) return;
    observer = new MutationObserver(() => {
      if (checkTimer) return;
      checkTimer = setTimeout(() => {
        checkTimer = null;
        handleAdState();
      }, 120);
    });

    const target = document.documentElement;
    if (target) {
      observer.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class']
      });
    }
  }

  async function loadConfig() {
    let base = FALLBACK_CONFIG;
    try {
      const url = chrome.runtime.getURL('rules/youtube_config.json');
      const res = await fetch(url);
      const json = await res.json();
      if (json && typeof json === 'object') {
        base = { ...FALLBACK_CONFIG, ...json };
      }
    } catch {
      base = FALLBACK_CONFIG;
    }

    if (settings.youtubeConfigOverride && typeof settings.youtubeConfigOverride === 'object') {
      config = { ...base, ...settings.youtubeConfigOverride };
    } else {
      config = base;
    }
  }

  async function init() {
    try {
      const data = await chrome.storage.local.get([STORAGE_KEY]);
      if (data[STORAGE_KEY]) {
        settings = { ...settings, ...data[STORAGE_KEY] };
      }
    } catch {
      // Proceed with defaults
    }

    await loadConfig();
    applyStyles();
    startObserver();
    handleAdState();

    // Backup lightweight poll for late-mounted players / SPA navigations
    setInterval(handleAdState, 800);
  }

  if (chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(async (changes, areaName) => {
      if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
      settings = { ...settings, ...(changes[STORAGE_KEY].newValue || {}) };
      await loadConfig();
      applyStyles();
      handleAdState();
    });
  }

  document.addEventListener('yt-navigate-finish', () => {
    applyStyles();
    handleAdState();
  });

  init();
})();
