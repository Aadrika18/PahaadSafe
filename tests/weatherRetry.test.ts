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
