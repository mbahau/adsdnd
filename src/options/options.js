import { ext } from '../shared/ext-api.js';
import { normalizeDomain, isValidCssSelector } from '../shared/rule-utils.js';

const els = {
  toast: document.getElementById('toast'),
  rsAdsBasic: document.getElementById('rsAdsBasic'),
  rsPrivacy: document.getElementById('rsPrivacy'),
  rsYouTube: document.getElementById('rsYouTube'),
  rsHotstar: document.getElementById('rsHotstar'),
  youtubeEnabled: document.getElementById('youtubeEnabled'),
  youtubeFastForward: document.getElementById('youtubeFastForward'),
  youtubeHideAnnotations: document.getElementById('youtubeHideAnnotations'),
  ytOverride: document.getElementById('ytOverride'),
  saveYtOverrideBtn: document.getElementById('saveYtOverrideBtn'),
  clearYtOverrideBtn: document.getElementById('clearYtOverrideBtn'),
  allowlistInput: document.getElementById('allowlistInput'),
  addAllowlistBtn: document.getElementById('addAllowlistBtn'),
  allowlistList: document.getElementById('allowlistList'),
  customDomainInput: document.getElementById('customDomainInput'),
  addCustomDomainBtn: document.getElementById('addCustomDomainBtn'),
  customDomainList: document.getElementById('customDomainList'),
  selectorHostInput: document.getElementById('selectorHostInput'),
  selectorCssInput: document.getElementById('selectorCssInput'),
  addSelectorBtn: document.getElementById('addSelectorBtn'),
  selectorList: document.getElementById('selectorList'),
  exportBtn: document.getElementById('exportBtn'),
  importInput: document.getElementById('importInput'),
  resetStatsBtn: document.getElementById('resetStatsBtn'),
  autoUpdateEnabled: document.getElementById('autoUpdateEnabled'),
  updateStatus: document.getElementById('updateStatus'),
  checkUpdatesBtn: document.getElementById('checkUpdatesBtn'),
  clearRemoteBtn: document.getElementById('clearRemoteBtn'),
  downloadUpdateLink: document.getElementById('downloadUpdateLink')
};

let settings = null;
let updates = null;
let toastTimer = null;

function notify(text, isError = false) {
  els.toast.textContent = text;
  els.toast.classList.toggle('error', isError);
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add('hidden'), 2400);
}

async function send(message) {
  const res = await ext.runtime.sendMessage(message);
  if (!res?.ok) throw new Error(res?.error || 'Operation failed');
  return res;
}

function renderChipList(ul, items, onRemove, emptyText) {
  ul.textContent = '';
  if (!items || items.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'empty-note';
    empty.style.border = 'none';
    empty.style.background = 'none';
    empty.textContent = emptyText;
    ul.appendChild(empty);
    return;
  }

  for (const item of items) {
    const li = document.createElement('li');
    const span = document.createElement('span');
    span.textContent = item;
    const btn = document.createElement('button');
    btn.className = 'remove-btn';
    btn.type = 'button';
    btn.title = `Remove ${item}`;
    btn.textContent = '×';
    btn.addEventListener('click', () => onRemove(item));
    li.appendChild(span);
    li.appendChild(btn);
    ul.appendChild(li);
  }
}

function renderSelectorList(customSelectors) {
  els.selectorList.textContent = '';
  const rows = [];
  for (const [host, list] of Object.entries(customSelectors || {})) {
    for (const sel of list) {
      rows.push({ host, sel });
    }
  }

  if (rows.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty-note';
    li.textContent = 'No custom hidden elements yet. Use "Pick & hide element" from the popup or add one above.';
    els.selectorList.appendChild(li);
    return;
  }

  for (const { host, sel } of rows) {
    const li = document.createElement('li');
    const meta = document.createElement('span');
    meta.className = 'sel-meta';
    const strong = document.createElement('strong');
    strong.textContent = `${host}: `;
    const code = document.createElement('code');
    code.textContent = sel;
    meta.appendChild(strong);
    meta.appendChild(code);

    const btn = document.createElement('button');
    btn.className = 'remove-btn';
    btn.type = 'button';
    btn.textContent = '×';
    btn.addEventListener('click', async () => {
      const next = { ...settings.customSelectors };
      next[host] = (next[host] || []).filter((s) => s !== sel);
      if (next[host].length === 0) delete next[host];
      await update({ customSelectors: next }, 'Removed selector');
    });

    li.appendChild(meta);
    li.appendChild(btn);
    els.selectorList.appendChild(li);
  }
}

function renderUpdates() {
  if (!updates) return;
  if (updates.lastError) {
    els.updateStatus.textContent = `Last check failed: ${updates.lastError}`;
    els.downloadUpdateLink.classList.add('hidden');
    return;
  }
  if (!updates.lastCheckedAt) {
    els.updateStatus.textContent = `Current version v${updates.currentVersion || '—'} • Not checked yet.`;
    els.downloadUpdateLink.classList.add('hidden');
    return;
  }
  const when = new Date(updates.lastCheckedAt).toLocaleString();
  const ytTag = updates.remoteYouTubeConfigVersion ? ` • YT rules v${updates.remoteYouTubeConfigVersion}` : '';
  const cosTag = updates.remoteCosmeticVersion ? ` • Cosmetic v${updates.remoteCosmeticVersion}` : '';
  if (updates.updateAvailable && updates.latestVersion) {
    els.updateStatus.textContent = `Update available: v${updates.latestVersion} (installed v${updates.currentVersion}) • Checked ${when}${ytTag}${cosTag}`;
    if (updates.releasesUrl) els.downloadUpdateLink.href = updates.releasesUrl;
    els.downloadUpdateLink.classList.remove('hidden');
  } else {
    els.updateStatus.textContent = `Up to date (v${updates.currentVersion}) • Checked ${when}${ytTag}${cosTag}`;
    els.downloadUpdateLink.classList.add('hidden');
  }
}

function render() {
  if (!settings) return;
  els.rsAdsBasic.checked = settings.rulesets.ads_basic !== false;
  els.rsPrivacy.checked = settings.rulesets.privacy_trackers !== false;
  els.rsYouTube.checked = settings.rulesets.youtube_rules !== false;
  els.rsHotstar.checked = settings.rulesets.hotstar_rules !== false;

  els.youtubeEnabled.checked = Boolean(settings.youtubeEnabled);
  els.youtubeFastForward.checked = Boolean(settings.youtubeFastForward);
  els.youtubeHideAnnotations.checked = Boolean(settings.youtubeHideAnnotations);
  els.autoUpdateEnabled.checked = Boolean(settings.autoUpdateEnabled);

  renderUpdates();

  els.ytOverride.value = settings.youtubeConfigOverride
    ? JSON.stringify(settings.youtubeConfigOverride, null, 2)
    : '';

  renderChipList(
    els.allowlistList,
    settings.allowlist,
    async (domain) => {
      const allowlist = settings.allowlist.filter((d) => d !== domain);
      await update({ allowlist }, `Removed ${domain}`);
    },
    'No allowlisted sites.'
  );

  renderChipList(
    els.customDomainList,
    settings.customBlockedDomains,
    async (domain) => {
      const customBlockedDomains = settings.customBlockedDomains.filter((d) => d !== domain);
      await update({ customBlockedDomains }, `Unblocked ${domain}`);
    },
    'No custom blocked domains.'
  );

  renderSelectorList(settings.customSelectors);
}

async function update(patch, msg = 'Saved') {
  try {
    const res = await send({ type: 'UPDATE_SETTINGS', patch });
    settings = res.settings;
    render();
    notify(msg);
  } catch (err) {
    notify(err.message, true);
  }
}

async function load() {
  try {
    const res = await send({ type: 'GET_STATE' });
    settings = res.settings;
    updates = res.updates || null;
    render();
  } catch (err) {
    notify(err.message, true);
  }
}

els.rsAdsBasic.addEventListener('change', () => update({ rulesets: { ads_basic: els.rsAdsBasic.checked } }));
els.rsPrivacy.addEventListener('change', () => update({ rulesets: { privacy_trackers: els.rsPrivacy.checked } }));
els.rsYouTube.addEventListener('change', () => update({ rulesets: { youtube_rules: els.rsYouTube.checked } }));
els.rsHotstar.addEventListener('change', () => update({ rulesets: { hotstar_rules: els.rsHotstar.checked } }));

els.youtubeEnabled.addEventListener('change', () => update({ youtubeEnabled: els.youtubeEnabled.checked }));
els.youtubeFastForward.addEventListener('change', () => update({ youtubeFastForward: els.youtubeFastForward.checked }));
els.youtubeHideAnnotations.addEventListener('change', () => update({ youtubeHideAnnotations: els.youtubeHideAnnotations.checked }));
els.autoUpdateEnabled.addEventListener('change', () => update({ autoUpdateEnabled: els.autoUpdateEnabled.checked }));

els.checkUpdatesBtn.addEventListener('click', async () => {
  els.checkUpdatesBtn.disabled = true;
  els.checkUpdatesBtn.textContent = 'Checking…';
  try {
    const res = await send({ type: 'CHECK_UPDATES' });
    updates = res.updates;
    renderUpdates();
    if (updates?.lastError) {
      notify(updates.lastError, true);
    } else if (updates?.updateAvailable) {
      notify(`New version v${updates.latestVersion} available`);
    } else {
      notify('Rules & selectors synced');
    }
  } catch (err) {
    notify(err.message, true);
  } finally {
    els.checkUpdatesBtn.disabled = false;
    els.checkUpdatesBtn.textContent = 'Check for updates now';
  }
});

els.clearRemoteBtn.addEventListener('click', async () => {
  try {
    await send({ type: 'CLEAR_REMOTE_UPDATES' });
    const res = await send({ type: 'GET_STATE' });
    updates = res.updates;
    renderUpdates();
    notify('Reverted to bundled selectors');
  } catch (err) {
    notify(err.message, true);
  }
});

els.saveYtOverrideBtn.addEventListener('click', async () => {
  const raw = els.ytOverride.value.trim();
  if (!raw) {
    await update({ youtubeConfigOverride: null }, 'Cleared override');
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('Override must be a JSON object');
    }
    await update({ youtubeConfigOverride: parsed }, 'Saved YouTube override');
  } catch (err) {
    notify(`Invalid JSON: ${err.message}`, true);
  }
});

els.clearYtOverrideBtn.addEventListener('click', () => update({ youtubeConfigOverride: null }, 'Reset to default config'));

els.addAllowlistBtn.addEventListener('click', async () => {
  const domain = normalizeDomain(els.allowlistInput.value);
  if (!domain) return notify('Enter a valid domain (e.g. example.com)', true);
  els.allowlistInput.value = '';
  const allowlist = Array.from(new Set([...settings.allowlist, domain]));
  await update({ allowlist }, `Allowlisted ${domain}`);
});

els.addCustomDomainBtn.addEventListener('click', async () => {
  const domain = normalizeDomain(els.customDomainInput.value);
  if (!domain) return notify('Enter a valid domain (e.g. ads.example.com)', true);
  els.customDomainInput.value = '';
  const customBlockedDomains = Array.from(new Set([...settings.customBlockedDomains, domain]));
  await update({ customBlockedDomains }, `Blocked ${domain}`);
});

els.addSelectorBtn.addEventListener('click', async () => {
  const host = normalizeDomain(els.selectorHostInput.value);
  const sel = els.selectorCssInput.value.trim();
  if (!host) return notify('Enter a valid domain', true);
  if (!isValidCssSelector(sel)) return notify('Enter a valid CSS selector', true);

  els.selectorCssInput.value = '';
  const current = settings.customSelectors[host] || [];
  const next = {
    ...settings.customSelectors,
    [host]: Array.from(new Set([...current, sel]))
  };
  await update({ customSelectors: next }, 'Added selector');
});

els.exportBtn.addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(settings, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `adsdnd-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  notify('Exported backup');
});

els.importInput.addEventListener('change', async () => {
  const file = els.importInput.files?.[0];
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const res = await send({ type: 'IMPORT_SETTINGS', settings: parsed });
    settings = res.settings;
    render();
    notify('Imported settings');
  } catch (err) {
    notify(`Import failed: ${err.message}`, true);
  } finally {
    els.importInput.value = '';
  }
});

els.resetStatsBtn.addEventListener('click', async () => {
  try {
    await send({ type: 'RESET_STATS' });
    notify('Counters reset');
  } catch (err) {
    notify(err.message, true);
  }
});

load();
