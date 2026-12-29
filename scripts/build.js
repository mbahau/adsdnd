import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, 'dist');

const COPY_ITEMS = [
  'icons',
  'rules',
  'src',
  'LICENSE'
];

// Exclude docs inside rules/ only if unneeded? Keeping rules/README.md preserves full license attribution!
function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function createBaseCopy(targetDir) {
  fs.rmSync(targetDir, { recursive: true, force: true });
  fs.mkdirSync(targetDir, { recursive: true });
  for (const item of COPY_ITEMS) {
    const src = path.join(ROOT, item);
    if (fs.existsSync(src)) {
      copyRecursive(src, path.join(targetDir, item));
    }
  }
}

function buildChromium(baseManifest) {
  const targetDir = path.join(DIST_DIR, 'chromium');
  createBaseCopy(targetDir);

  const manifest = structuredClone(baseManifest);
  manifest.minimum_chrome_version = '111';
  writeJson(path.join(targetDir, 'manifest.json'), manifest);
  console.log(`✓ Built Chromium package (Edge/Chrome/Brave/Arc/Opera/Vivaldi/AI browsers) -> dist/chromium`);
}

function buildFirefox(baseManifest) {
  const targetDir = path.join(DIST_DIR, 'firefox');
  createBaseCopy(targetDir);

  const manifest = structuredClone(baseManifest);
  // Firefox MV3 uses background.scripts instead of background.service_worker
  const swPath = manifest.background?.service_worker || 'src/background/service-worker.js';
  manifest.background = {
    scripts: [swPath],
    type: 'module'
  };

  // Firefox requires gecko ID + min version 128 for MV3 `world: "MAIN"` support
  manifest.browser_specific_settings = {
    gecko: {
      id: 'adsdnd@mbahau.github.io',
      strict_min_version: '128.0',
      data_collection_permissions: {
        required: ['none']
      }
    }
  };

  // Firefox handles host_permissions cleanly; keep declarativeNetRequestFeedback for local badge/debug
  writeJson(path.join(targetDir, 'manifest.json'), manifest);
  console.log(`✓ Built Firefox package (Firefox 128+/Zen/LibreWolf/Floorp/Waterfox) -> dist/firefox`);
}

function main() {
  const baseManifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const target = (process.argv[2] || 'all').toLowerCase();

  if (target === 'all' || target === 'chromium') {
    buildChromium(baseManifest);
  }
  if (target === 'all' || target === 'firefox') {
    buildFirefox(baseManifest);
  }
  if (!['all', 'chromium', 'firefox'].includes(target)) {
    console.error(`Unknown target "${target}". Use: all | chromium | firefox`);
    process.exit(1);
  }
}

main();
