import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDnrAllowRule,
  buildDnrBlockRule,
  compareVersions,
  isHostnameAllowlisted,
  isValidCssSelector,
  mergeSettings,
  normalizeDomain,
  parseAbpDomainList,
  parseHostsList,
  sanitizeCosmeticSelectors,
  sanitizeDomainList,
  sanitizeYouTubeConfig
} from '../src/shared/rule-utils.js';
import { DEFAULT_SETTINGS } from '../src/shared/defaults.js';

describe('normalizeDomain', () => {
  it('strips protocols, www, ports, paths, and trailing dots', () => {
    assert.equal(normalizeDomain('https://www.Example.COM:8080/path?x=1#top'), 'example.com');
    assert.equal(normalizeDomain('*.ads.example.net.'), 'ads.example.net');
  });

  it('rejects invalid inputs', () => {
    assert.equal(normalizeDomain(''), null);
    assert.equal(normalizeDomain('not a domain'), null);
    assert.equal(normalizeDomain('http://localhost/foo'), null);
    assert.equal(normalizeDomain('-bad.example.com'), null);
  });
});

describe('isHostnameAllowlisted', () => {
  it('matches exact domains and subdomains', () => {
    const list = ['example.com', 'news.org'];
    assert.equal(isHostnameAllowlisted('example.com', list), true);
    assert.equal(isHostnameAllowlisted('www.sub.example.com', list), true);
    assert.equal(isHostnameAllowlisted('notexample.com', list), false);
    assert.equal(isHostnameAllowlisted('other.net', list), false);
  });
});

describe('isValidCssSelector', () => {
  it('accepts normal selectors and rejects injection tokens', () => {
    assert.equal(isValidCssSelector('#ad-banner'), true);
    assert.equal(isValidCssSelector('.promo > div.card'), true);
    assert.equal(isValidCssSelector('div { display: block; }'), false);
    assert.equal(isValidCssSelector('<script>alert(1)</script>'), false);
    assert.equal(isValidCssSelector('   '), false);
  });
});

describe('parseHostsList', () => {
  it('parses plain domains and 0.0.0.0/127.0.0.1 entries while skipping protected hosts', () => {
    const sample = `
      # Comment line
      0.0.0.0 tracker.example.com # inline comment
      127.0.0.1 ads.example.org
      doubleclick.net
      github.com
      localhost
    `;
    const result = parseHostsList(sample);
    assert.equal(result.has('tracker.example.com'), true);
    assert.equal(result.has('ads.example.org'), true);
    assert.equal(result.has('doubleclick.net'), true);
    assert.equal(result.has('github.com'), false);
  });
});

describe('parseAbpDomainList', () => {
  it('parses strict domain rules and respects third-party flag', () => {
    const sample = `
      [Adblock Plus 2.0]
      ! Comment
      ||ads-a.example.com^
      ||tracker-b.example.com^$third-party
      ||tracker-c.example.com^$domain=foo.com
      @@||allowed.example.com^
      example.com##.ad-box
      ||github.com^
      ||ads-a.example.com/path/script.js
    `;
    const entries = parseAbpDomainList(sample);
    assert.deepEqual(entries.get('ads-a.example.com'), { thirdParty: false });
    assert.deepEqual(entries.get('tracker-b.example.com'), { thirdParty: true });
    assert.equal(entries.has('tracker-c.example.com'), false);
    assert.equal(entries.has('allowed.example.com'), false);
    assert.equal(entries.has('github.com'), false);
  });
});

describe('DNR rule builders', () => {
  it('builds valid block and allow rules', () => {
    const block = buildDnrBlockRule(7, 'ads.example.com', { priority: 1, thirdParty: true });
    assert.equal(block.id, 7);
    assert.equal(block.priority, 1);
    assert.equal(block.action.type, 'block');
    assert.equal(block.condition.urlFilter, '||ads.example.com^');
    assert.equal(block.condition.domainType, 'thirdParty');

    const allow = buildDnrAllowRule(1, 'trusted.example.com', 100);
    assert.equal(allow.action.type, 'allow');
    assert.deepEqual(allow.condition.initiatorDomains, ['trusted.example.com']);
  });
});

describe('sanitizeDomainList and mergeSettings', () => {
  it('deduplicates, sorts, and safely merges partial settings', () => {
    assert.deepEqual(
      sanitizeDomainList(['WWW.B.com', 'a.com', 'b.com', 'bad!']),
      ['a.com', 'b.com']
    );

    const merged = mergeSettings(DEFAULT_SETTINGS, {
      enabled: false,
      rulesets: { privacy_trackers: false },
      allowlist: ['WWW.Example.com'],
      customSelectors: {
        'Example.com': ['.banner', 'bad { color: red }', '.banner']
      }
    });

    assert.equal(merged.enabled, false);
    assert.equal(merged.rulesets.ads_basic, true);
    assert.equal(merged.rulesets.privacy_trackers, false);
    assert.equal(merged.autoUpdateEnabled, true);
    assert.deepEqual(merged.allowlist, ['example.com']);
    assert.deepEqual(merged.customSelectors['example.com'], ['.banner']);
  });
});

describe('self-update helpers', () => {
  it('compares semantic versions accurately', () => {
    assert.equal(compareVersions('1.3.0', '1.2.9'), 1);
    assert.equal(compareVersions('v1.2.0', '1.2.0'), 0);
    assert.equal(compareVersions('1.1.5', '1.2.0'), -1);
    assert.equal(compareVersions('2.0', '1.9.9'), 1);
  });

  it('sanitizes remote cosmetic selectors and drops unsafe tokens', () => {
    const cleaned = sanitizeCosmeticSelectors([
      '.ad-slot',
      '.ad-slot',
      '.card > .promo',
      'div { background: url(evil) }',
      '<script>',
      ''
    ]);
    assert.deepEqual(cleaned, ['.ad-slot', '.card > .promo']);
    assert.equal(sanitizeCosmeticSelectors('not-an-array'), null);
  });

  it('sanitizes remote YouTube config and clamps playback rate', () => {
    const cleaned = sanitizeYouTubeConfig({
      skipButtonSelectors: ['.ytp-skip-ad-button', 'bad { }'],
      adShowingClasses: ['ad-showing', 'bad class!'],
      fastForwardPlaybackRate: 99,
      evilKey: 'ignored'
    });
    assert.deepEqual(cleaned, {
      skipButtonSelectors: ['.ytp-skip-ad-button'],
      adShowingClasses: ['ad-showing'],
      fastForwardPlaybackRate: 16
    });
    assert.equal(sanitizeYouTubeConfig([]), null);

    const merged = mergeSettings(DEFAULT_SETTINGS, {
      youtubeConfigOverride: {
        skipButtonSelectors: ['.ytp-skip-ad-button', 'evil { color: red }'],
        bogusKey: 123
      }
    });
    assert.deepEqual(merged.youtubeConfigOverride, {
      skipButtonSelectors: ['.ytp-skip-ad-button']
    });
  });
});
