import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const ROOT = process.cwd();
const CHROMIUM_DIST = path.join(ROOT, 'dist', 'chromium');
const FIREFOX_DIST = path.join(ROOT, 'dist', 'firefox');

const CANDIDATES = {
  chrome: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ],
  edge: [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/microsoft-edge',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ],
  firefox: [
    'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
    `${process.env.LOCALAPPDATA || ''}\\Mozilla Firefox\\firefox.exe`,
    '/usr/bin/firefox',
    '/Applications/Firefox.app/Contents/MacOS/firefox'
  ]
};

function findBrowser(name) {
  return CANDIDATES[name].find((p) => p && fs.existsSync(p)) || null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on('error', reject);
  });
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForHttp(url, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch {
      // Retry
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class WsClient {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', (e) => reject(e.error || new Error('WebSocket error')), { once: true });
    });
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) {
          reject(new Error(typeof msg.error === 'string' ? msg.error : JSON.stringify(msg.error)));
        } else {
          resolve(msg.result);
        }
      }
    });
  }

  async send(method, params = {}, sessionId = undefined) {
    await this.ready;
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timeout waiting for ${method}`));
      }, 15000);
      this.pending.set(id, {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        }
      });
      this.ws.send(JSON.stringify(payload));
    });
  }

  close() {
    try {
      this.ws.close();
    } catch {
      // Ignore
    }
  }
}

function startFixtureServer() {
  return new Promise((resolve) => {
    const html = `<!doctype html><html><head><title>AdsDND Test</title></head><body>
      <div id="test-ad" class="adsbygoogle">FAKE AD</div>
      <div id="real-content">REAL CONTENT</div>
    </body></html>`;
    const server = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(html);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, url: `http://127.0.0.1:${port}/` });
    });
  });
}

async function testChromiumBrowser(name, exe, fixtureUrl) {
  const port = await getFreePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), `adsdnd-${name}-`));
  const proc = spawn(
    exe,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--enable-unsafe-extension-debugging',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  let client = null;
  try {
    const version = await waitForHttp(`http://127.0.0.1:${port}/json/version`, 15000);
    client = new WsClient(version.webSocketDebuggerUrl);

    // Install unpacked extension via CDP (works in modern Chrome 137+ and Edge)
    const { id: extId } = await client.send('Extensions.loadUnpacked', { path: CHROMIUM_DIST });
    if (!extId) throw new Error('Extensions.loadUnpacked returned no extension ID');

    // Open fixture page and verify cosmetic script hides .adsbygoogle while keeping #real-content visible
    const { targetId } = await client.send('Target.createTarget', { url: fixtureUrl });
    const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: true });
    await client.send('Page.enable', {}, sessionId);
    await client.send('Runtime.enable', {}, sessionId);

    // Wait briefly for content script + storage read + style injection
    let adHidden = false;
    let realVisible = false;
    let styleInjected = false;
    for (let i = 0; i < 20; i++) {
      const evalRes = await client.send(
        'Runtime.evaluate',
        {
          returnByValue: true,
          expression: `({
            style: Boolean(document.getElementById('adsdnd-cosmetic-style')),
            adDisplay: getComputedStyle(document.getElementById('test-ad')).display,
            realDisplay: getComputedStyle(document.getElementById('real-content')).display
          })`
        },
        sessionId
      );
      const val = evalRes?.result?.value;
      if (val) {
        styleInjected = val.style;
        adHidden = val.adDisplay === 'none';
        realVisible = val.realDisplay !== 'none';
        if (styleInjected && adHidden && realVisible) break;
      }
      await sleep(250);
    }

    if (!styleInjected || !adHidden || !realVisible) {
      throw new Error(`Cosmetic check failed: style=${styleInjected}, adHidden=${adHidden}, realVisible=${realVisible}`);
    }

    // Verify popup page loads and initializes cleanly
    const popupTarget = await client.send('Target.createTarget', {
      url: `chrome-extension://${extId}/src/popup/popup.html`
    });
    const popupAttach = await client.send('Target.attachToTarget', { targetId: popupTarget.targetId, flatten: true });
    await client.send('Runtime.enable', {}, popupAttach.sessionId);
    await sleep(600);
    const popupCheck = await client.send(
      'Runtime.evaluate',
      {
        returnByValue: true,
        expression: `({
          title: document.title,
          hasToggle: Boolean(document.getElementById('globalToggle')),
          status: document.getElementById('statusLabel')?.textContent || ''
        })`
      },
      popupAttach.sessionId
    );
    const pv = popupCheck?.result?.value;
    if (!pv?.hasToggle) throw new Error(`Popup failed to render: ${JSON.stringify(pv)}`);

    // Verify options page loads cleanly
    const optsTarget = await client.send('Target.createTarget', {
      url: `chrome-extension://${extId}/src/options/options.html`
    });
    const optsAttach = await client.send('Target.attachToTarget', { targetId: optsTarget.targetId, flatten: true });
    await sleep(500);
    const optsCheck = await client.send(
      'Runtime.evaluate',
      {
        returnByValue: true,
        expression: `({
          hasRulesetToggle: Boolean(document.getElementById('rsAdsBasic')),
          title: document.title
        })`
      },
      optsAttach.sessionId
    );
    const ov = optsCheck?.result?.value;
    if (!ov?.hasRulesetToggle) throw new Error(`Options page failed to render: ${JSON.stringify(ov)}`);

    console.log(`✓ [${name}] loaded (id=${extId}), cosmetic hiding verified, popup & options rendered`);
  } finally {
    client?.close();
    proc.kill();
    await sleep(300);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Ignore locked temp file on Windows
    }
  }
}

async function testFirefox(exe, fixtureUrl) {
  const port = await getFreePort();
  const profileDir = fs.mkdtempSync(path.join(os.tmpdir(), 'adsdnd-firefox-'));
  const proc = spawn(
    exe,
    [
      '-headless',
      '-no-remote',
      '-profile',
      profileDir,
      `--remote-debugging-port=${port}`,
      'about:blank'
    ],
    { stdio: 'ignore' }
  );

  let client = null;
  try {
    // Wait for WebDriver BiDi WebSocket endpoint
    const wsUrl = `ws://127.0.0.1:${port}/session`;
    let connected = false;
    for (let i = 0; i < 40; i++) {
      try {
        client = new WsClient(wsUrl);
        await client.ready;
        connected = true;
        break;
      } catch {
        client?.close();
        await sleep(300);
      }
    }
    if (!connected) throw new Error('Timed out connecting to Firefox WebDriver BiDi');

    await client.send('session.new', { capabilities: {} });

    // Install unpacked Firefox MV3 extension via BiDi webExtension.install
    const installRes = await client.send('webExtension.install', {
      extensionData: { type: 'path', path: FIREFOX_DIST }
    });
    const extId = installRes?.extension;
    if (!extId) throw new Error(`webExtension.install returned no ID: ${JSON.stringify(installRes)}`);

    // Navigate to local fixture page and verify cosmetic script hides fake ad
    const tree = await client.send('browsingContext.getTree', {});
    const contextId = tree?.contexts?.[0]?.context;
    if (!contextId) throw new Error('No browsing context found in Firefox');

    await client.send('browsingContext.navigate', {
      context: contextId,
      url: fixtureUrl,
      wait: 'complete'
    });

    let styleInjected = false;
    let adHidden = false;
    let realVisible = false;
    for (let i = 0; i < 20; i++) {
      const evalRes = await client.send('script.evaluate', {
        target: { context: contextId },
        awaitPromise: false,
        expression: `JSON.stringify({
          style: Boolean(document.getElementById('adsdnd-cosmetic-style')),
          adDisplay: getComputedStyle(document.getElementById('test-ad')).display,
          realDisplay: getComputedStyle(document.getElementById('real-content')).display
        })`
      });
      const raw = evalRes?.result?.value;
      if (raw) {
        const val = JSON.parse(raw);
        styleInjected = val.style;
        adHidden = val.adDisplay === 'none';
        realVisible = val.realDisplay !== 'none';
        if (styleInjected && adHidden && realVisible) break;
      }
      await sleep(250);
    }

    if (!styleInjected || !adHidden || !realVisible) {
      throw new Error(`Firefox cosmetic check failed: style=${styleInjected}, adHidden=${adHidden}, realVisible=${realVisible}`);
    }

    console.log(`✓ [firefox] loaded (id=${extId}), cosmetic hiding verified`);
  } finally {
    client?.close();
    proc.kill();
    await sleep(400);
    try {
      fs.rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // Ignore locked temp file on Windows
    }
  }
}

async function main() {
  if (!fs.existsSync(CHROMIUM_DIST) || !fs.existsSync(FIREFOX_DIST)) {
    throw new Error('Missing dist builds. Run `node scripts/build.js` first.');
  }

  const { server, url } = await startFixtureServer();
  const results = [];
  try {
    for (const browser of ['chrome', 'edge']) {
      const exe = findBrowser(browser);
      if (!exe) {
        console.log(`- [${browser}] skipped (not installed)`);
        continue;
      }
      try {
        await testChromiumBrowser(browser, exe, url);
        results.push({ browser, ok: true });
      } catch (err) {
        console.error(`✗ [${browser}] FAILED: ${err.message}`);
        results.push({ browser, ok: false, error: err.message });
      }
    }

    const ffExe = findBrowser('firefox');
    if (!ffExe) {
      console.log('- [firefox] skipped (not installed)');
    } else {
      try {
        await testFirefox(ffExe, url);
        results.push({ browser: 'firefox', ok: true });
      } catch (err) {
        console.error(`✗ [firefox] FAILED: ${err.message}`);
        results.push({ browser: 'firefox', ok: false, error: err.message });
      }
    }
  } finally {
    server.close();
  }

  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    process.exit(1);
  }
  console.log(`\nAll ${results.length} tested browser(s) passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
