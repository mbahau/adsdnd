import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import {
  buildDnrBlockRule,
  parseAbpDomainList,
  parseHostsList
} from '../src/shared/rule-utils.js';

const RULES_DIR = path.resolve('rules');
const SOURCES_PATH = path.join(RULES_DIR, 'sources.json');
const STRICT = process.argv.includes('--strict');

function fetchText(url, timeoutMs = 25000, redirectsLeft = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          'User-Agent': 'CleanShield-RuleUpdater/1.0 (+https://github.com/mbahau/cleanshield)',
          'Accept-Encoding': 'identity'
        }
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, url).toString();
          resolve(fetchText(nextUrl, timeoutMs, redirectsLeft - 1));
          return;
        }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} ${res.statusMessage || ''}`.trim()));
          return;
        }
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', reject);
      }
    );
    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`Request timed out after ${timeoutMs}ms`));
    });
    req.on('error', reject);
  });
}

async function compileRuleset(rulesetId, config) {
  const merged = new Map(); // domain -> { thirdParty: boolean, priorityRank: number }
  let fetchedCount = 0;

  for (let sIdx = 0; sIdx < config.sources.length; sIdx++) {
    const source = config.sources[sIdx];
    process.stdout.write(`[${rulesetId}] Fetching ${source.name}... `);
    try {
      const text = await fetchText(source.url);
      if (source.format === 'hosts') {
        const domains = parseHostsList(text);
        for (const d of domains) {
          if (!merged.has(d)) merged.set(d, { thirdParty: false, priorityRank: sIdx });
        }
        console.log(`OK (${domains.size} domains)`);
      } else if (source.format === 'abp') {
        const entries = parseAbpDomainList(text);
        for (const [d, opts] of entries.entries()) {
          const existing = merged.get(d);
          if (!existing) {
            merged.set(d, { thirdParty: opts.thirdParty, priorityRank: sIdx });
          } else if (existing.thirdParty && !opts.thirdParty) {
            merged.set(d, { thirdParty: false, priorityRank: Math.min(existing.priorityRank, sIdx) });
          }
        }
        console.log(`OK (${entries.size} domains)`);
      }
      fetchedCount += 1;
    } catch (err) {
      console.log(`FAILED (${err.message})`);
      if (STRICT) throw err;
    }
  }

  const outPath = path.join(RULES_DIR, `${rulesetId}.json`);
  if (fetchedCount === 0) {
    if (fs.existsSync(outPath)) {
      console.warn(`[${rulesetId}] Keeping existing ${outPath} (all upstream fetches failed).`);
      return;
    }
    throw new Error(`[${rulesetId}] No upstream lists fetched and no existing file found.`);
  }

  // Prioritize earlier sources (e.g., Peter Lowe's curated A-Z list) and shorter/root domains first
  // so capping stays high-signal instead of dropping letters g-z.
  const prioritized = Array.from(merged.entries()).sort((a, b) => {
    if (a[1].priorityRank !== b[1].priorityRank) {
      return a[1].priorityRank - b[1].priorityRank;
    }
    const labelsA = a[0].split('.').length;
    const labelsB = b[0].split('.').length;
    if (labelsA !== labelsB) return labelsA - labelsB;
    return a[0].localeCompare(b[0]);
  });

  const capped = prioritized
    .slice(0, config.maxRules || 10000)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const rules = capped.map(([domain, opts], index) =>
    buildDnrBlockRule(index + 1, domain, { priority: 1, thirdParty: opts.thirdParty })
  );

  fs.writeFileSync(outPath, `${JSON.stringify(rules, null, 2)}\n`, 'utf8');
  console.log(`[${rulesetId}] Wrote ${rules.length} DNR rules (from ${merged.size} unique domains) -> ${outPath}`);
}

async function main() {
  const sources = JSON.parse(fs.readFileSync(SOURCES_PATH, 'utf8'));
  for (const [rulesetId, config] of Object.entries(sources)) {
    await compileRuleset(rulesetId, config);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
