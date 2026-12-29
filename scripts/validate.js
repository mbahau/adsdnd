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

function validateManifest() {
  const manifest = readJson('manifest.json');
  if (!manifest) return null;

  if (manifest.manifest_version !== 3) {
    fail(`manifest_version must be 3 (found ${manifest.manifest_version})`);
  }

  for (const iconPath of Object.values(manifest.icons || {})) {
    checkExists(iconPath, 'manifest.icons');
  }
  for (const iconPath of Object.values(manifest.action?.default_icon || {})) {
    checkExists(iconPath, 'manifest.action.default_icon');
  }
  if (manifest.action?.default_popup) {
    checkExists(manifest.action.default_popup, 'manifest.action.default_popup');
  }
  if (manifest.background?.service_worker) {
    checkExists(manifest.background.service_worker, 'manifest.background.service_worker');
  }
  if (manifest.options_ui?.page) {
    checkExists(manifest.options_ui.page, 'manifest.options_ui.page');
  }

  for (const cs of manifest.content_scripts || []) {
    for (const jsFile of cs.js || []) {
      checkExists(jsFile, 'manifest.content_scripts');
    }
  }

  for (const war of manifest.web_accessible_resources || []) {
    for (const res of war.resources || []) {
      checkExists(res, 'manifest.web_accessible_resources');
    }
  }

  const ruleResources = manifest.declarative_net_request?.rule_resources || [];
  if (ruleResources.length === 0) {
    fail('No declarative_net_request.rule_resources defined.');
  }

  for (const rs of ruleResources) {
    validateRuleset(rs.id, rs.path);
  }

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

validateManifest();
readJson('rules/cosmetic_selectors.json');
readJson('rules/youtube_config.json');
validateJsSyntax();

if (errors.length > 0) {
  console.error('\nValidation FAILED:');
  for (const e of errors) console.error(`  ✗ ${e}`);
  process.exit(1);
}

console.log('\nAll CleanShield validations passed.');
