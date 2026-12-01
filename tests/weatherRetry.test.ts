import test from 'node:test';
import assert from 'node:assert/strict';
import { clearWeatherCacheForTest, getCorridorWeather } from '../src/server/weatherService';

const payload = () => ({
  hourly: { time: ['2026-11-30T12:00'], temperature_2m: [20], relative_humidity_2m: [50], precipitation: [0.1], rain: [0.1], weather_code: [1], wind_speed_10m: [5] },
  daily: { time: ['2026-11-30'], weather_code: [1], precipitation_sum: [0.1], precipitation_hours: [1], temperature_2m_max: [22], temperature_2m_min: [10], wind_speed_10m_max: [8] },
});

test('Open-Meteo 429 is retried and then succeeds', async () => {
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls === 1
      ? new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } })
      : new Response(JSON.stringify([payload(), payload(), payload()]), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await getCorridorWeather(true);
    assert.equal(res.status, 'ok');
    assert.equal(Object.keys(res.nodes).length, 3);
    assert.equal(calls, 2); // 1 rate-limited attempt + 1 successful batched request
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});

test('Persistent 429 returns unavailable, then cooldown avoids hammering the API', async () => {
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
  }) as typeof fetch;
  try {
    const first = await getCorridorWeather(true);
    assert.equal(first.status, 'unavailable');
    assert.match(first.error_message || '', /HTTP 429/);
    assert.equal(calls, 3); // MAX_ATTEMPTS for the single batched request
    const callsAfterFirst = calls;
    const second = await getCorridorWeather(false);
    assert.equal(second.status, 'unavailable');
    assert.equal(calls, callsAfterFirst); // no new upstream calls during cooldown
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});

test('All corridor nodes are fetched in ONE batched Open-Meteo request', async () => {
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  const urls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request) => {
    urls.push(String(input));
    return new Response(JSON.stringify([payload(), payload(), payload()]), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await getCorridorWeather(true);
    assert.equal(res.status, 'ok');
    assert.deepEqual(Object.keys(res.nodes), ['CORR_LOWER_SHIVMANDIR', 'CORR_MID_GALOGI', 'CORR_UPPER_JPBEND']);
    assert.equal(urls.length, 1);
    const u = new URL(urls[0]);
    assert.equal(u.searchParams.get('latitude'), '30.4124,30.4225,30.4491');
    assert.equal(u.searchParams.get('longitude'), '78.0805,78.0724,78.0821');
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});

test('Unexpected Open-Meteo response shape is reported as unavailable, not guessed', async () => {
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  globalThis.fetch = (async () =>
    new Response(JSON.stringify(payload()), { status: 200 })) as typeof fetch;
  try {
    const res = await getCorridorWeather(true);
    assert.equal(res.status, 'unavailable');
    assert.match(res.error_message || '', /expected 3/);
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});

test('Frontend API client retries a 503 (Render waking up) and then succeeds', async () => {
  const original = globalThis.fetch;
  const { apiGet } = await import('../src/lib/api');
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return calls === 1
      ? new Response('Service Unavailable', { status: 503 })
      : new Response(JSON.stringify({ status: 'ok' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    const res = await apiGet<{ status: string }>('/api/health');
    assert.equal(res.status, 'ok');
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
  }
});

test('Frontend API client does not retry a normal 4xx error', async () => {
  const original = globalThis.fetch;
  const { apiPost } = await import('../src/lib/api');
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ error: 'Origin and destination must differ.' }), { status: 400, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    await assert.rejects(apiPost('/api/plan', {}), /must differ/);
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

// ---------------------------------------------------------------------------
// Browser relay fallback (server rate-limited by Open-Meteo)
// ---------------------------------------------------------------------------
import { ingestRelayedForecast, RELAYED_SOURCE_LABEL, CORRIDOR_NODES } from '../src/server/weatherService';
import { CORRIDOR_FORECAST_POINTS, buildCorridorForecastUrl } from '../src/lib/openMeteoRequest';
import { relayForecastIfServerLacksIt } from '../src/lib/api';

const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Realistic Open-Meteo multi-location payload: grid-snapped coords, 3 past + 14 forecast
// days (17 daily values, 408 hourly values), exactly like the live API response.
function relayPayload(overrides: (loc: any, i: number) => void = () => {}) {
  const today = todayIst();
  const d0 = new Date(`${today}T00:00:00Z`);
  const days = Array.from({ length: 17 }, (_, k) => new Date(d0.getTime() + (k - 3) * 86400000).toISOString().slice(0, 10));
  const hours = days.flatMap((d) => Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`));
  const n = hours.length;
  return CORRIDOR_NODES.map((node, i) => {
    const loc: any = {
      latitude: node.latitude - 0.008, longitude: node.longitude - 0.017, timezone: 'Asia/Kolkata',
      hourly: { time: hours, temperature_2m: Array(n).fill(14.2), relative_humidity_2m: Array(n).fill(60), precipitation: Array(n).fill(0.4), rain: Array(n).fill(0.4), weather_code: Array(n).fill(61), wind_speed_10m: Array(n).fill(5) },
      daily: {
        time: days,
        weather_code: days.map((d) => (d === today ? 61 : 1)),
        precipitation_sum: days.map((d) => (d === today ? 9.6 : 0)),
        precipitation_hours: days.map((d) => (d === today ? 6 : 0)),
        temperature_2m_max: Array(17).fill(18), temperature_2m_min: Array(17).fill(8), wind_speed_10m_max: Array(17).fill(10),
      },
    };
    overrides(loc, i);
    return loc;
  });
}

test('Shared request URL uses the same coordinates as the server corridor nodes', () => {
  assert.deepEqual(
    CORRIDOR_FORECAST_POINTS.map((p) => [p.node_id, p.latitude, p.longitude]),
    CORRIDOR_NODES.map((n) => [n.node_id, n.latitude, n.longitude])
  );
  const u = new URL(buildCorridorForecastUrl());
  assert.equal(u.hostname, 'api.open-meteo.com');
  assert.equal(u.searchParams.get('latitude'), '30.4124,30.4225,30.4491');
});

test('Relay: accepted when the server is rate-limited, then served as status ok with a relayed label', async () => {
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  globalThis.fetch = (async () => new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } })) as typeof fetch;
  try {
    assert.equal((await getCorridorWeather(true)).status, 'unavailable');
    const r = ingestRelayedForecast(relayPayload());
    assert.deepEqual(r, { accepted: true, status: 'ok' });
    const w = await getCorridorWeather(false);
    assert.equal(w.status, 'ok');
    assert.equal(w.source, RELAYED_SOURCE_LABEL);
    assert.equal(Object.keys(w.nodes).length, 3);
    const mid = w.nodes['CORR_MID_GALOGI'].daily.find((d) => d.date === todayIst());
    assert.equal(mid?.precipitation_sum_mm, 9.6);
    // A second relay while the forecast is fresh is ignored, not an error.
    const again = ingestRelayedForecast(relayPayload());
    assert.equal(again.accepted, false);
    assert.equal((again as any).invalid, false);
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});

test('Relay: malformed or implausible forecasts are rejected and nothing is cached', async () => {
  clearWeatherCacheForTest();
  const cases: Array<[string, unknown, RegExp]> = [
    ['not a list', { hourly: {} }, /JSON list/],
    ['two locations', relayPayload().slice(0, 2), /expected 3/],
    ['wrong place', relayPayload((l, i) => { if (i === 1) l.latitude = 28.6; }), /coordinates/],
    ['wrong timezone', relayPayload((l) => { l.timezone = 'GMT'; }), /timezone/],
    ['absurd rain', relayPayload((l, i) => { if (i === 0) l.daily.precipitation_sum[5] = 99999; }), /out of range/],
    ['string value', relayPayload((l) => { l.hourly.precipitation[3] = '5'; }), /non-numeric/],
    ['stale dates', relayPayload((l) => { l.daily.time = l.daily.time.map((d: string) => d.replace(/^\d{4}/, '2020')); }), /today/],
  ];
  for (const [name, payload, re] of cases) {
    const r = ingestRelayedForecast(payload);
    assert.equal(r.accepted, false, name);
    assert.match((r as any).reason, re, name);
    assert.equal((r as any).invalid, true, name);
  }
  clearWeatherCacheForTest();
});

test('Browser relay: when the server says unavailable, the browser fetches Open-Meteo and posts it to /api/weather/relay', async () => {
  const original = globalThis.fetch;
  const seen: string[] = [];
  let relayedBody: unknown = null;
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    seen.push(`${init?.method || 'GET'} ${url.replace(/\?.*/, '')}`);
    if (url.endsWith('/api/weather')) {
      return new Response(JSON.stringify({ forecast: { status: 'unavailable' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (url.startsWith('https://api.open-meteo.com/')) {
      return new Response(JSON.stringify(relayPayload()), { status: 200 });
    }
    if (url.endsWith('/api/weather/relay')) {
      relayedBody = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ accepted: true, status: 'ok' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`unexpected ${url}`);
  }) as typeof fetch;
  try {
    await relayForecastIfServerLacksIt();
    assert.deepEqual(seen, ['GET /api/weather', 'GET https://api.open-meteo.com/v1/forecast', 'POST /api/weather/relay']);
    assert.ok(Array.isArray(relayedBody) && (relayedBody as unknown[]).length === 3);
  } finally {
    globalThis.fetch = original;
  }
});

test('Browser relay: does nothing extra when the server already has a forecast', async () => {
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls++;
    return new Response(JSON.stringify({ forecast: { status: 'ok' } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  try {
    await relayForecastIfServerLacksIt();
    assert.equal(calls, 1);
  } finally {
    globalThis.fetch = original;
  }
});

test('HTTP: POST /api/weather/relay works from the Vercel origin (CORS preflight + validation)', async () => {
  const { createApp } = await import('../server.js');
  const original = globalThis.fetch;
  clearWeatherCacheForTest();
  const app = createApp();
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const origin = 'https://pahaad-safe.vercel.app';
  try {
    const pre = await original(`${base}/api/weather/relay`, {
      method: 'OPTIONS',
      headers: { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
    });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), origin);

    const bad = await original(`${base}/api/weather/relay`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ nope: true }),
    });
    assert.equal(bad.status, 400);

    const good = await original(`${base}/api/weather/relay`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify(relayPayload()),
    });
    assert.equal(good.status, 200);
    assert.deepEqual(await good.json(), { accepted: true, status: 'ok' });

    // Server-side Open-Meteo is unreachable here, yet the routes endpoint now has weather.
    globalThis.fetch = (async () => new Response('rate limited', { status: 429 })) as typeof fetch;
    const routes = await original(`${base}/api/routes`, { headers: { Origin: origin } }).then((r) => r.json());
    assert.equal(routes.weather_status, 'ok');
  } finally {
    globalThis.fetch = original;
    server.close();
    clearWeatherCacheForTest();
  }
});
