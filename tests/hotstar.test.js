import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SCRIPT_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src', 'content', 'hotstar.js'),
  'utf8'
);

const HOTSTAR_CONFIG = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), 'rules', 'hotstar_config.json'), 'utf8')
);

class FakeElement {
  constructor(tag, { attrs = {}, textContent = '', children = [], disabled = false, visible = true } = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = new Map(Object.entries(attrs));
    this.textContent = textContent;
    this.children = children;
    this.disabled = disabled;
    this._visible = visible;
    this.id = attrs.id || '';
    this.clicked = 0;
    this.dispatchedEvents = [];
    this.listeners = new Map();
    this.parentElement = null;
    this._queryMap = new Map();
    for (const c of children) c.parentElement = this;
  }
  getAttribute(name) {
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }
  setAttribute(name, val) {
    this.attrs.set(name, String(val));
    if (name === 'id') this.id = String(val);
  }
  appendChild(child) {
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  remove() {
    if (this.parentElement) {
      this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      this.parentElement = null;
    }
  }
  getBoundingClientRect() {
    return this._visible
      ? { left: 10, top: 10, width: 100, height: 30 }
      : { left: 0, top: 0, width: 0, height: 0 };
  }
  click() {
    this.clicked += 1;
  }
  dispatchEvent(evt) {
    this.dispatchedEvents.push(evt.type);
    return true;
  }
  addEventListener(evt, fn) {
    if (!this.listeners.has(evt)) this.listeners.set(evt, []);
    this.listeners.get(evt).push(fn);
  }
  querySelector(selector) {
    if (this._queryMap.has(selector)) return this._queryMap.get(selector)[0] || null;
    if (selector === 'video') {
      return this.children.find((c) => c.tagName === 'VIDEO') || null;
    }
    return null;
  }
  querySelectorAll(selector) {
    if (this._queryMap.has(selector)) return this._queryMap.get(selector);
    if (selector === 'video') return this.children.filter((c) => c.tagName === 'VIDEO');
    if (selector === 'button') return this.children.filter((c) => c.tagName === 'BUTTON');
    if (selector === 'span, div, p, button') {
      return this.children.filter((c) => ['SPAN', 'DIV', 'P', 'BUTTON'].includes(c.tagName));
    }
    return [];
  }
}

class FakeHTMLElement extends FakeElement {}

function createHotstarDomSandbox({ hostname = 'www.hotstar.com', settings = { enabled: true, youtubeFastForward: true, allowlist: [] }, player } = {}) {
  const sentMessages = [];
  const head = new FakeElement('head');
  const body = new FakeElement('body');
  const docEl = new FakeElement('html');
  docEl.appendChild(head);
  docEl.appendChild(body);
  if (player) body.appendChild(player);

  const byId = new Map();
  let intervalCb = null;

  const origAppend = head.appendChild.bind(head);
  head.appendChild = (el) => {
    if (el.id) byId.set(el.id, el);
    return origAppend(el);
  };

  const doc = {
    documentElement: docEl,
    head,
    body,
    getElementById(id) {
      const el = byId.get(id);
      if (el && !el.parentElement) {
        byId.delete(id);
        return null;
      }
      return el || null;
    },
    createElement(tag) {
      return new FakeHTMLElement(tag);
    },
    querySelector(sel) {
      if (sel === 'video' && player) return player.querySelector('video');
      return null;
    },
    querySelectorAll(sel) {
      if (sel === "[data-testid='player-container']" && player) return [player];
      if (sel === 'video' && player) return player.querySelectorAll('video');
      return [];
    }
  };

  const sandbox = {
    location: { hostname, origin: `https://${hostname}` },
    document: doc,
    Element: FakeElement,
    HTMLElement: FakeHTMLElement,
    MouseEvent: class MouseEvent {
      constructor(type, opts) { this.type = type; this.opts = opts; }
    },
    PointerEvent: class PointerEvent {
      constructor(type, opts) { this.type = type; this.opts = opts; }
    },
    MutationObserver: class MutationObserver {
      constructor(cb) { this.cb = cb; }
      observe() {}
    },
    getComputedStyle() {
      return { display: 'block', visibility: 'visible', opacity: '1' };
    },
    fetch() {
      return Promise.resolve({ json: () => Promise.resolve(HOTSTAR_CONFIG) });
    },
    setInterval(cb) {
      intervalCb = cb;
      return 1;
    },
    setTimeout(cb) {
      return cb;
    },
    clearTimeout() {},
    addEventListener() {},
    browser: {
      runtime: {
        getURL(p) { return `ext://${p}`; },
        sendMessage(msg) { sentMessages.push(msg); }
      },
      storage: {
        local: {
          get() { return Promise.resolve({ adsdnd_settings: settings }); }
        },
        onChanged: { addListener() {} }
      }
    }
  };
  sandbox.window = sandbox;

  vm.runInNewContext(SCRIPT_SOURCE, sandbox);

  return {
    docEl,
    head,
    sentMessages,
    tick: () => intervalCb && intervalCb(),
    flush: () => new Promise((r) => setImmediate(r))
  };
}

describe('hotstar.js', () => {
  it('sets data-adsdnd-hotstar="on" and injects hide CSS when active', async () => {
    const env = createHotstarDomSandbox();
    await env.flush();
    await env.flush();

    assert.equal(env.docEl.getAttribute('data-adsdnd-hotstar'), 'on');
    const style = env.head.children.find((c) => c.id === 'adsdnd-hotstar-style');
    assert.ok(style, 'Expected #adsdnd-hotstar-style to be injected');
    assert.ok(style.textContent.includes("div[data-testid^='bbtype-video']"));
  });

  it('sets data-adsdnd-hotstar="off" and omits CSS when host is allowlisted', async () => {
    const env = createHotstarDomSandbox({
      hostname: 'www.hotstar.com',
      settings: { enabled: true, youtubeFastForward: true, allowlist: ['hotstar.com'] }
    });
    await env.flush();
    await env.flush();

    assert.equal(env.docEl.getAttribute('data-adsdnd-hotstar'), 'off');
    const style = env.head.children.find((c) => c.id === 'adsdnd-hotstar-style');
    assert.equal(style, undefined);
  });

  it('clicks visible skip button and reports ad_skipped', async () => {
    const video = new FakeHTMLElement('video');
    video.muted = false;
    video.playbackRate = 1;
    video.currentTime = 42;
    video.duration = 7200;

    const adBadge = new FakeHTMLElement('span', { attrs: { 'data-testid': 'ad-badge' }, textContent: 'Ad 1 of 2' });
    const skipBtn = new FakeHTMLElement('button', { attrs: { 'data-testid': 'skip-ad-button' }, textContent: 'Skip Ad' });
    const player = new FakeHTMLElement('div', { children: [video, adBadge, skipBtn] });
    player._queryMap.set("[data-testid='ad-badge']", [adBadge]);
    player._queryMap.set("[data-testid='skip-ad-button']", [skipBtn]);

    const env = createHotstarDomSandbox({ player });
    await env.flush();
    await env.flush();

    assert.equal(skipBtn.clicked, 1);
    assert.ok(skipBtn.dispatchedEvents.includes('pointerdown'));
    assert.ok(skipBtn.dispatchedEvents.includes('click'));
    assert.equal(env.sentMessages.length, 1);
    assert.equal(env.sentMessages[0].type, 'REPORT_HOTSTAR_AD');
    assert.equal(env.sentMessages[0].reason, 'ad_skipped');
    assert.equal(video.currentTime, 42);
  });

  it('mutes and fast-forwards unskippable/SSAI ads without seeking, then restores state', async () => {
    const video = new FakeHTMLElement('video');
    video.muted = false;
    video.playbackRate = 1;
    video.currentTime = 1200;
    video.duration = 7200;

    const adBadge = new FakeHTMLElement('span', { textContent: 'Ad 1 of 2', visible: true });
    const player = new FakeHTMLElement('div', { children: [video, adBadge] });

    const env = createHotstarDomSandbox({ player });
    await env.flush();
    await env.flush();

    assert.equal(video.muted, true);
    assert.equal(video.playbackRate, 16);
    assert.equal(video.currentTime, 1200);
    assert.equal(env.sentMessages[0].reason, 'ad_fast_forwarded');

    // Simulate ad ending
    adBadge._visible = false;
    env.tick();

    assert.equal(video.muted, false);
    assert.equal(video.playbackRate, 1);
    assert.equal(video.currentTime, 1200);
  });

  it('does not trigger on normal movie titles containing "ad"', async () => {
    const video = new FakeHTMLElement('video');
    video.muted = false;
    video.playbackRate = 1;
    video.currentTime = 300;
    const titleEl = new FakeHTMLElement('span', { textContent: 'Mayan: Beyond the Shadows' });
    const player = new FakeHTMLElement('div', { children: [video, titleEl] });

    const env = createHotstarDomSandbox({ player });
    await env.flush();
    await env.flush();

    assert.equal(video.muted, false);
    assert.equal(video.playbackRate, 1);
    assert.equal(env.sentMessages.length, 0);
  });
});
