import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const ROOT = process.cwd();
const MAX_STATIC_RULES_PER_SET = 30000;
const VALID_ACTION_TYPES = new Set(['block', 'allow', 'redirect', 'upgradeScheme', 'modifyHeaders', 'allowAllRequests']);

const errors = [];

function fail(msg) {
  errors.push(msg);
}

function readJson(relPath) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing file: ${relPath}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (err) {
    fail(`Invalid JSON in ${relPath}: ${err.message}`);
    return null;
  }
}

function checkExists(relPath, context) {
  const abs = path.join(ROOT, relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing referenced asset (${context}): ${relPath}`);
  }
}

function validateManifest(baseDir = ROOT, label = 'source') {
  const manifestPath = path.join(baseDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    fail(`[${label}] Missing file: manifest.json`);
    return null;
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    fail(`[${label}] Invalid JSON in manifest.json: ${err.message}`);
    return null;
  }

  const checkInBase = (relPath, context) => {
    if (!fs.existsSync(path.join(baseDir, relPath))) {
      fail(`[${label}] Missing referenced asset (${context}): ${relPath}`);
    }
  };

  if (manifest.manifest_version !== 3) {
    fail(`[${label}] manifest_version must be 3 (found ${manifest.manifest_version})`);
  }

  for (const iconPath of Object.values(manifest.icons || {})) {
    checkInBase(iconPath, 'manifest.icons');
  }
  for (const iconPath of Object.values(manifest.action?.default_icon || {})) {
    checkInBase(iconPath, 'manifest.action.default_icon');
  }
  if (manifest.action?.default_popup) {
    checkInBase(manifest.action.default_popup, 'manifest.action.default_popup');
  }
  if (manifest.background?.service_worker) {
    checkInBase(manifest.background.service_worker, 'manifest.background.service_worker');
  }
  for (const bgScript of manifest.background?.scripts || []) {
    checkInBase(bgScript, 'manifest.background.scripts');
  }
  if (manifest.options_ui?.page) {
    checkInBase(manifest.options_ui.page, 'manifest.options_ui.page');
  }

  if (label === 'firefox') {
    if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
      fail('[firefox] background.scripts is required for Firefox MV3');
    }
    if (manifest.background?.service_worker) {
      fail('[firefox] background.service_worker should be omitted in Firefox build');
    }
    if (!manifest.browser_specific_settings?.gecko?.id) {
      fail('[firefox] browser_specific_settings.gecko.id is required');
    }
    if (manifest.browser_specific_settings?.gecko?.strict_min_version !== '128.0') {
      fail('[firefox] strict_min_version should be 128.0 for MAIN-world content scripts');
    }
  }

  for (const cs of manifest.content_scripts || []) {
    for (const jsFile of cs.js || []) {
      checkInBase(jsFile, 'manifest.content_scripts');
    }
  }

  for (const war of manifest.web_accessible_resources || []) {
    for (const res of war.resources || []) {
      checkInBase(res, 'manifest.web_accessible_resources');
    }
  }

  const ruleResources = manifest.declarative_net_request?.rule_resources || [];
  if (ruleResources.length === 0) {
    fail(`[${label}] No declarative_net_request.rule_resources defined.`);
  }

  for (const rs of ruleResources) {
    if (label === 'source') {
      validateRuleset(rs.id, rs.path);
    } else {
      checkInBase(rs.path, `manifest.declarative_net_request.${rs.id}`);
    }
  }

  console.log(`✓ Manifest [${label}] valid`);
  return manifest;
}

function validateRuleset(id, relPath) {
  const rules = readJson(relPath);
  if (!Array.isArray(rules)) {
    fail(`Ruleset ${id} (${relPath}) must be a JSON array.`);
    return;
  }
  if (rules.length === 0) {
    fail(`Ruleset ${id} (${relPath}) is empty.`);
    return;
  }
  if (rules.length > MAX_STATIC_RULES_PER_SET) {
    fail(`Ruleset ${id} exceeds MV3 limit (${rules.length} > ${MAX_STATIC_RULES_PER_SET}).`);
  }

  const seenIds = new Set();
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!Number.isInteger(r?.id) || r.id < 1) {
      fail(`Ruleset ${id}[${i}]: invalid id ${r?.id}`);
      break;
    }
    if (seenIds.has(r.id)) {
      fail(`Ruleset ${id}[${i}]: duplicate id ${r.id}`);
      break;
    }
    seenIds.add(r.id);

    if (!Number.isInteger(r?.priority) || r.priority < 1) {
      fail(`Ruleset ${id}[${i}]: invalid priority ${r?.priority}`);
      break;
    }
    if (!VALID_ACTION_TYPES.has(r?.action?.type)) {
      fail(`Ruleset ${id}[${i}]: invalid action.type ${r?.action?.type}`);
      break;
    }
    if (!r?.condition || typeof r.condition !== 'object') {
      fail(`Ruleset ${id}[${i}]: missing condition`);
      break;
    }
  }

  console.log(`✓ Ruleset ${id} (${relPath}): ${rules.length} valid rules`);
}

function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(full));
    } else if (entry.name.endsWith('.js')) {
      results.push(full);
    }
  }
  return results;
}

function readText(relPath) {
  const abs = path.join(ROOT, relPath);
  return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
}

function validateSyncContracts(manifest) {
  const pkg = readJson('package.json');
  const optionsHtml = readText('src/options/options.html') || '';
  const agentsMd = readText('AGENTS.md') || '';
  const changelogMd = readText('CHANGELOG.md') || '';
  const readmeMd = readText('README.md') || '';
  const defaultsJs = readText('src/shared/defaults.js') || '';
  const cosmeticJs = readText('src/content/cosmetic.js') || '';
  const youtubeJs = readText('src/content/youtube.js') || '';
  const ytBlockerJs = readText('src/content/youtube-blocker.js') || '';
  const hotstarJs = readText('src/content/hotstar.js') || '';
  const hotstarBlockerJs = readText('src/content/hotstar-blocker.js') || '';
  const rulesReadme = readText('rules/README.md') || '';
  const sources = readJson('rules/sources.json') || {};

  // 1. Version sync across manifest, package, options UI, AGENTS.md, and CHANGELOG.md
  const version = manifest?.version;
  if (version) {
    if (pkg?.version !== version) {
      fail(`Version drift: package.json (${pkg?.version}) !== manifest.json (${version})`);
    }
    const optMatch = optionsHtml.match(/AdsDND v([\d.]+)/);
    if (!optMatch || optMatch[1] !== version) {
      fail(`Version drift: src/options/options.html (${optMatch?.[1] || 'missing'}) !== manifest.json (${version})`);
    }
    const agentsMatch = agentsMd.match(/Current version:\*\*\s*`([\d.]+)`/);
    if (!agentsMatch || agentsMatch[1] !== version) {
      fail(`Version drift: AGENTS.md (${agentsMatch?.[1] || 'missing'}) !== manifest.json (${version})`);
    }
    const changelogMatch = changelogMd.match(/^##\s*\[([\d.]+)\]/m);
    if (!changelogMatch || changelogMatch[1] !== version) {
      fail(`Version drift: CHANGELOG.md latest entry (${changelogMatch?.[1] || 'missing'}) !== manifest.json (${version})`);
    }
    const readmeMatch = readmeMd.match(/version-([\d.]+)-emerald/);
    if (!readmeMatch || readmeMatch[1] !== version) {
      fail(`Version drift: README.md badge (${readmeMatch?.[1] || 'missing'}) !== manifest.json (${version})`);
    }
  }

  // 2. Ruleset ID sync between manifest.json and src/shared/defaults.js
  const manifestRulesetIds = (manifest?.declarative_net_request?.rule_resources || []).map((r) => r.id).sort();
  const defaultsListMatch = defaultsJs.match(/ALL_RULESET_IDS\s*=\s*\[([^\]]+)\]/);
  const defaultsRulesetIds = defaultsListMatch
    ? defaultsListMatch[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean).sort()
    : [];
  if (JSON.stringify(manifestRulesetIds) !== JSON.stringify(defaultsRulesetIds)) {
    fail(`Ruleset ID drift: manifest.json [${manifestRulesetIds.join(', ')}] !== defaults.js [${defaultsRulesetIds.join(', ')}]`);
  }

  // 3. Upstream filter sources must exist in manifest & be attributed in rules/README.md
  for (const [rulesetId, cfg] of Object.entries(sources)) {
    if (!manifestRulesetIds.includes(rulesetId)) {
      fail(`Source drift: rules/sources.json defines "${rulesetId}" missing from manifest.json`);
    }
    for (const src of cfg.sources || []) {
      const key = src.name.split(/\s+/)[0];
      if (!rulesReadme.includes(key)) {
        fail(`Attribution drift: "${src.name}" in rules/sources.json is not credited in rules/README.md`);
      }
    }
  }

  // 4. Storage key sync between defaults.js and standalone content scripts
  const storageKeyMatch = defaultsJs.match(/SETTINGS:\s*'([^']+)'/);
  const settingsKey = storageKeyMatch?.[1];
  if (settingsKey) {
    for (const [file, text] of [['src/content/cosmetic.js', cosmeticJs], ['src/content/youtube.js', youtubeJs], ['src/content/hotstar.js', hotstarJs]]) {
      const m = text.match(/STORAGE_KEY\s*=\s*'([^']+)'/);
      if (!m || m[1] !== settingsKey) {
        fail(`Storage key drift: ${file} (${m?.[1] || 'missing'}) !== defaults.js (${settingsKey})`);
      }
    }
  }
  const updatesKeyMatch = defaultsJs.match(/UPDATES:\s*'([^']+)'/);
  const updatesKey = updatesKeyMatch?.[1];
  if (updatesKey) {
    for (const [file, text] of [['src/content/cosmetic.js', cosmeticJs], ['src/content/youtube.js', youtubeJs], ['src/content/hotstar.js', hotstarJs]]) {
      const m = text.match(/UPDATES_KEY\s*=\s*'([^']+)'/);
      if (!m || m[1] !== updatesKey) {
        fail(`Updates key drift: ${file} (${m?.[1] || 'missing'}) !== defaults.js (${updatesKey})`);
      }
    }
  }

  // 5. YouTube & Hotstar MAIN <-> isolated world contract sync
  for (const token of ['data-adsdnd-yt', 'adsdnd-yt-main', 'AD_PAYLOAD_STRIPPED']) {
    if (!ytBlockerJs.includes(token) || !youtubeJs.includes(token)) {
      fail(`YouTube IPC drift: token "${token}" missing in either youtube-blocker.js or youtube.js`);
    }
  }
  for (const token of ['data-adsdnd-hotstar', 'adsdnd-hotstar-main', 'AD_PAYLOAD_STRIPPED']) {
    if (!hotstarBlockerJs.includes(token) || !hotstarJs.includes(token)) {
      fail(`Hotstar IPC drift: token "${token}" missing in either hotstar-blocker.js or hotstar.js`);
    }
  }

  // 6. Cross-browser API check: forbid bare `chrome.` inside src/
  for (const file of collectJsFiles(path.join(ROOT, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    if (/\bchrome\./.test(content)) {
      fail(`Cross-browser drift: bare "chrome." found in ${path.relative(ROOT, file)} — use ext from src/shared/ext-api.js`);
    }
  }

  console.log('✓ Cross-file sync contracts passed (versions, rulesets, attribution, storage keys, YouTube IPC, cross-browser API)');
}

function validateJsSyntax() {
  const files = [
    ...collectJsFiles(path.join(ROOT, 'src')),
    ...collectJsFiles(path.join(ROOT, 'scripts')),
    ...collectJsFiles(path.join(ROOT, 'tests'))
  ];
  for (const file of files) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (err) {
      fail(`JS syntax error in ${path.relative(ROOT, file)}: ${err.stderr?.toString() || err.message}`);
    }
  }
  console.log(`✓ Checked syntax of ${files.length} JS files`);
}

const sourceManifest = validateManifest(ROOT, 'source');
if (process.argv.includes('--dist')) {
  validateManifest(path.join(ROOT, 'dist', 'chromium'), 'chromium');
  validateManifest(path.join(ROOT, 'dist', 'firefox'), 'firefox');
}
validateSyncContracts(sourceManifest);
readJson('rules/cosmetic_selectors.json');
readJson('rules/youtube_config.json');
readJson('rules/hotstar_config.json');
validateJsSyntax();

if (errors.length > 0) {
  console.error('\nValidation FAILED:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

console.log('\nAll AdsDND validations passed.');
