import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const SCRIPT_SOURCE = fs.readFileSync(
  path.join(process.cwd(), 'src', 'content', 'hotstar-blocker.js'),
  'utf8'
);

function createHotstarSandbox({ flag = 'on' } = {}) {
  const postedMessages = [];
  const attrs = new Map();
  if (flag !== null) attrs.set('data-adsdnd-hotstar', flag);

  class FakeResponse {
    constructor(url, body) {
      this.url = url;
      this._body = body;
    }
    json() {
      return Promise.resolve(structuredClone(this._body));
    }
  }

  const sandbox = {
    location: { origin: 'https://www.hotstar.com' },
    document: {
      documentElement: {
        getAttribute(name) {
          return attrs.has(name) ? attrs.get(name) : null;
        },
        setAttribute(name, val) {
          attrs.set(name, String(val));
        }
      }
    },
    Response: FakeResponse,
    WeakSet,
    Object,
    Array,
    JSON: { parse: JSON.parse },
    postMessage(msg, targetOrigin) {
      postedMessages.push({ msg, targetOrigin });
    }
  };
  sandbox.window = sandbox;

  vm.runInNewContext(SCRIPT_SOURCE, sandbox);
  return { sandbox, postedMessages, attrs, FakeResponse };
}

function makeSampleWatchPayload() {
  return {
    success: {
      page: {
        spaces: {
          player: {
            widget_wrappers: [
              {
                widget: {
                  data: {
                    content_id: '1271740400',
                    media_asset: {
                      primary: {
                        content_url: 'https://hses.akamaized.net/movie/master.m3u8'
                      }
                    },
                    drm: {
                      license_url: 'https://api.hotstar.com/drm/license'
                    },
                    intervention_data: {
                      interventions: [
                        { meta: { preroll: { ad_url: 'https://ads.hotstar.com/preroll' } } }
                      ],
                      sources: [
                        { meta: { midroll: [{ offset_ms: 600000 }] }, label: 'midroll-1' }
                      ]
                    }
                  }
                }
              }
            ]
          }
        }
      }
    }
  };
}

describe('hotstar-blocker.js', () => {
  it('strips intervention_data ads via JSON.parse while preserving movie playback fields', () => {
    const { sandbox, postedMessages } = createHotstarSandbox({ flag: 'on' });
    const raw = JSON.stringify(makeSampleWatchPayload());

    const parsed = sandbox.JSON.parse(raw);
    const data = parsed.success.page.spaces.player.widget_wrappers[0].widget.data;

    assert.equal(data.content_id, '1271740400');
    assert.equal(data.media_asset.primary.content_url, 'https://hses.akamaized.net/movie/master.m3u8');
    assert.equal(data.drm.license_url, 'https://api.hotstar.com/drm/license');
    assert.equal(Array.isArray(data.intervention_data.interventions), true);
    assert.equal(data.intervention_data.interventions.length, 0);
    assert.equal(data.intervention_data.sources[0].meta.midroll.length, 0);
    assert.equal(postedMessages.length, 1);
    assert.equal(postedMessages[0].msg.source, 'adsdnd-hotstar-main');
    assert.equal(postedMessages[0].msg.type, 'AD_PAYLOAD_STRIPPED');
    assert.equal(postedMessages[0].targetOrigin, 'https://www.hotstar.com');
  });

  it('strips intervention_data assigned to window.__NEXT_DATA__', () => {
    const { sandbox, postedMessages } = createHotstarSandbox({ flag: 'on' });
    sandbox.window.__NEXT_DATA__ = makeSampleWatchPayload();

    const data = sandbox.window.__NEXT_DATA__.success.page.spaces.player.widget_wrappers[0].widget.data;
    assert.equal(Array.isArray(data.intervention_data.interventions), true);
    assert.equal(data.intervention_data.interventions.length, 0);
    assert.equal(data.intervention_data.sources[0].meta.midroll.length, 0);
    assert.equal(postedMessages.length, 1);
  });

  it('strips ad payloads from Response.prototype.json on Hotstar API URLs and skips non-API URLs', async () => {
    const { postedMessages, FakeResponse } = createHotstarSandbox({ flag: 'on' });

    const apiRes = new FakeResponse('https://www.hotstar.com/api/internal/bff/v2/slugs/movies/watch', makeSampleWatchPayload());
    const apiJson = await apiRes.json();
    const apiData = apiJson.success.page.spaces.player.widget_wrappers[0].widget.data;
    assert.equal(Array.isArray(apiData.intervention_data.interventions), true);
    assert.equal(apiData.intervention_data.interventions.length, 0);
    assert.equal(postedMessages.length, 1);

    const staticRes = new FakeResponse('https://secure-media.hotstar.com/static/theme.json', makeSampleWatchPayload());
    const staticJson = await staticRes.json();
    const staticData = staticJson.success.page.spaces.player.widget_wrappers[0].widget.data;
    assert.equal(staticData.intervention_data.interventions.length, 1);
    assert.equal(postedMessages.length, 1);
  });

  it('respects data-adsdnd-hotstar="off" and leaves payloads untouched', async () => {
    const { sandbox, postedMessages, FakeResponse } = createHotstarSandbox({ flag: 'off' });
    const parsed = sandbox.JSON.parse(JSON.stringify(makeSampleWatchPayload()));
    assert.equal(parsed.success.page.spaces.player.widget_wrappers[0].widget.data.intervention_data.interventions.length, 1);

    const apiRes = new FakeResponse('https://www.hotstar.com/api/internal/bff/v2/watch', makeSampleWatchPayload());
    const apiJson = await apiRes.json();
    assert.equal(apiJson.success.page.spaces.player.widget_wrappers[0].widget.data.intervention_data.interventions.length, 1);
    assert.equal(postedMessages.length, 0);
  });

  it('does not post AD_PAYLOAD_STRIPPED when payload has no ads', () => {
    const { sandbox, postedMessages } = createHotstarSandbox({ flag: 'on' });
    const clean = {
      success: {
        page: {
          spaces: {
            player: {
              widget_wrappers: [
                {
                  widget: {
                    data: {
                      content_id: '1271740400',
                      intervention_data: { interventions: [] }
                    }
                  }
                }
              ]
            }
          }
        }
      }
    };
    sandbox.JSON.parse(JSON.stringify(clean));
    assert.equal(postedMessages.length, 0);
  });
});
