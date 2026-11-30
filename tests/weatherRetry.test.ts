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
      : new Response(JSON.stringify(payload()), { status: 200 });
  }) as typeof fetch;
  try {
    const res = await getCorridorWeather(true);
    assert.equal(res.status, 'ok');
    assert.equal(Object.keys(res.nodes).length, 3);
    assert.equal(calls, 4); // 1 retried + 3 nodes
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
    const callsAfterFirst = calls;
    const second = await getCorridorWeather(false);
    assert.equal(second.status, 'unavailable');
    assert.equal(calls, callsAfterFirst); // no new upstream calls during cooldown
  } finally {
    globalThis.fetch = original;
    clearWeatherCacheForTest();
  }
});
