import { ext } from '../shared/ext-api.js';

const els = {
  globalToggle: document.getElementById('globalToggle'),
  statusLabel: document.getElementById('statusLabel'),
  siteHost: document.getElementById('siteHost'),
  siteToggleBtn: document.getElementById('siteToggleBtn'),
  tabBlocked: document.getElementById('tabBlocked'),
  ytSkipped: document.getElementById('ytSkipped'),
  totalBlocked: document.getElementById('totalBlocked'),
  youtubeToggle: document.getElementById('youtubeToggle'),
  cosmeticToggle: document.getElementById('cosmeticToggle'),
  debugToggle: document.getElementById('debugToggle'),
  pickerBtn: document.getElementById('pickerBtn'),
  optionsBtn: document.getElementById('optionsBtn'),
  debugPanel: document.getElementById('debugPanel'),
  debugList: document.getElementById('debugList'),
  clearDebugBtn: document.getElementById('clearDebugBtn'),
  updateBanner: document.getElementById('updateBanner'),
  errorBanner: document.getElementById('errorBanner')
};

let currentState = null;

function showError(msg) {
  if (!msg) {
    els.errorBanner.classList.add('hidden');
    els.errorBanner.textContent = '';
    return;
  }
  els.errorBanner.textContent = msg;
  els.errorBanner.classList.remove('hidden');
}

async function send(message) {
  const res = await ext.runtime.sendMessage(message);
  if (!res?.ok) {
    throw new Error(res?.error || 'Request failed');
  }
  return res;
}

function render(state) {
  currentState = state;
  const { settings, stats, updates, activeTab, debugLog } = state;

  els.globalToggle.classList.toggle('active', settings.enabled);

  if (!settings.enabled) {
    els.statusLabel.textContent = 'Protection disabled globally';
    els.statusLabel.className = 'subtitle off';
  } else if (activeTab?.isAllowlisted) {
    els.statusLabel.textContent = 'Paused on this site';
    els.statusLabel.className = 'subtitle paused';
  } else {
    els.statusLabel.textContent = 'Protection active';
    els.statusLabel.className = 'subtitle';
  }

  if (activeTab?.hostname) {
    els.siteHost.textContent = activeTab.hostname;
    els.siteToggleBtn.disabled = false;
    els.siteToggleBtn.textContent = activeTab.isAllowlisted ? 'Resume on site' : 'Pause on site';
    els.siteToggleBtn.classList.toggle('paused', activeTab.isAllowlisted);
    els.pickerBtn.disabled = !settings.enabled || activeTab.isAllowlisted;
  } else {
    els.siteHost.textContent = 'System / browser page';
    els.siteToggleBtn.disabled = true;
    els.siteToggleBtn.textContent = 'Pause on site';
    els.siteToggleBtn.classList.remove('paused');
    els.pickerBtn.disabled = true;
  }

  els.tabBlocked.textContent = String(activeTab?.blockedCount ?? 0);
  els.ytSkipped.textContent = String(stats?.youtubeAdsSkipped ?? 0);
  els.totalBlocked.textContent = String(stats?.totalBlocked ?? 0);

  els.youtubeToggle.checked = Boolean(settings.youtubeEnabled);
  els.cosmeticToggle.checked = Boolean(settings.cosmeticEnabled);
  els.debugToggle.checked = Boolean(settings.debugMode);

  if (updates?.updateAvailable && updates?.latestVersion) {
    els.updateBanner.textContent = `Update available: v${updates.latestVersion} (current v${updates.currentVersion}) →`;
    if (updates.releasesUrl) els.updateBanner.href = updates.releasesUrl;
    els.updateBanner.classList.remove('hidden');
  } else {
    els.updateBanner.classList.add('hidden');
  }

  if (settings.debugMode) {
    els.debugPanel.classList.remove('hidden');
    els.debugList.textContent = '';
    if (!debugLog || debugLog.length === 0) {
      const li = document.createElement('li');
      li.textContent = 'No matches captured yet. Reload this tab to inspect.';
      els.debugList.appendChild(li);
    } else {
      for (const entry of debugLog) {
        const li = document.createElement('li');
        li.textContent = `[${entry.rulesetId}] ${entry.target} (#${entry.ruleId})`;
        els.debugList.appendChild(li);
      }
    }
  } else {
    els.debugPanel.classList.add('hidden');
  }
}

async function refresh() {
  try {
    showError('');
    const state = await send({ type: 'GET_STATE' });
    render(state);
  } catch (err) {
    showError(err.message);
  }
}

els.globalToggle.addEventListener('click', async () => {
  if (!currentState) return;
  try {
    await send({ type: 'UPDATE_SETTINGS', patch: { enabled: !currentState.settings.enabled } });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

els.siteToggleBtn.addEventListener('click', async () => {
  const host = currentState?.activeTab?.hostname;
  if (!host) return;
  try {
    await send({ type: 'TOGGLE_ALLOWLIST', hostname: host });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

els.youtubeToggle.addEventListener('change', async () => {
  try {
    await send({ type: 'UPDATE_SETTINGS', patch: { youtubeEnabled: els.youtubeToggle.checked } });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

els.cosmeticToggle.addEventListener('change', async () => {
  try {
    await send({ type: 'UPDATE_SETTINGS', patch: { cosmeticEnabled: els.cosmeticToggle.checked } });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

els.debugToggle.addEventListener('change', async () => {
  try {
    await send({ type: 'UPDATE_SETTINGS', patch: { debugMode: els.debugToggle.checked } });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

els.pickerBtn.addEventListener('click', async () => {
  try {
    await send({ type: 'START_PICKER' });
    window.close();
  } catch (err) {
    showError(err.message);
  }
});

els.optionsBtn.addEventListener('click', () => {
  ext.runtime.openOptionsPage();
});

els.clearDebugBtn.addEventListener('click', async () => {
  try {
    await send({ type: 'CLEAR_DEBUG_LOG' });
    await refresh();
  } catch (err) {
    showError(err.message);
  }
});

refresh();
