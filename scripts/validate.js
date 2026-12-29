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

validateManifest(ROOT, 'source');
if (process.argv.includes('--dist')) {
  validateManifest(path.join(ROOT, 'dist', 'chromium'), 'chromium');
  validateManifest(path.join(ROOT, 'dist', 'firefox'), 'firefox');
}
readJson('rules/cosmetic_selectors.json');
readJson('rules/youtube_config.json');
validateJsSyntax();

if (errors.length > 0) {
  console.error('\nValidation FAILED:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

console.log('\nAll AdsDND validations passed.');
