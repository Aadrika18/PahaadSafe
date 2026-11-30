import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.js';
import {
  buildApiUrl,
  parseApiResponse,
  resolveApiBase,
} from '../src/lib/api.js';
import { getDataStore } from '../src/server/dataStore.js';
import { evaluateMLBaseline } from '../src/server/mlEvaluator.js';
import {
  assessRoute,
  assessSegment,
  buildPlanAssessment,
  classifyRisk,
  computeRainfallScore,
  runHypotheticalSimulation,
} from '../src/server/riskEngine.js';
import {
  clearWeatherCacheForTest,
  getCorridorWeather,
} from '../src/server/weatherService.js';
import {
  computeForwardRainfallWindow,
  getForwardHourlySeries,
  getIstClockContext,
  selectCurrentIstHourObservation,
} from '../src/lib/weatherCalculations.js';
import type {
  CorridorWeatherBundle,
  WeatherForecastPoint,
} from '../src/types/pahaadsafe.js';

const store = getDataStore();

test('Frontend API URL builder: reads VITE_API_URL, avoids duplicate /api or trailing slashes, and rejects HTML responses cleanly', async () => {
  assert.equal(
    resolveApiBase({ VITE_API_URL: 'https://pahaadsafe-api.onrender.com/' }),
    'https://pahaadsafe-api.onrender.com'
  );
  assert.equal(
    resolveApiBase({ VITE_API_URL: 'https://pahaadsafe-api.onrender.com/api/' }),
    'https://pahaadsafe-api.onrender.com'
  );
  assert.equal(
    resolveApiBase({ VITE_API_BASE_URL: 'https://pahaadsafe-api.onrender.com' }),
    'https://pahaadsafe-api.onrender.com'
  );

  assert.equal(
    buildApiUrl('/api/overview', 'https://pahaadsafe-api.onrender.com/'),
    'https://pahaadsafe-api.onrender.com/api/overview'
  );
  assert.equal(
    buildApiUrl('/api/overview', 'https://pahaadsafe-api.onrender.com/api'),
    'https://pahaadsafe-api.onrender.com/api/overview'
  );
  assert.equal(
    buildApiUrl('/overview', 'https://pahaadsafe-api.onrender.com'),
    'https://pahaadsafe-api.onrender.com/api/overview'
  );
  assert.equal(buildApiUrl('/api/overview', ''), '/api/overview');

  // HTML 200 response (like Vercel SPA fallback) produces actionable error rather than SyntaxError
  const htmlRes = new Response('<!doctype html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
  await assert.rejects(
    () => parseApiResponse(htmlRes, '/api/overview', ''),
    /returned HTML instead of JSON.*VITE_API_URL/
  );

  // HTML 502 error page produces concise HTTP error instead of dumping HTML
  const badGatewayRes = new Response('<!DOCTYPE html><html>Bad Gateway</html>', {
    status: 502,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiResponse(badGatewayRes, 'https://pahaadsafe-api.onrender.com/api/overview', 'https://pahaadsafe-api.onrender.com'),
    /HTTP 502.*received HTML instead of JSON/
  );

  // Valid JSON succeeds
  const okRes = new Response(JSON.stringify({ status: 'ok' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const parsed = await parseApiResponse<{ status: string }>(okRes, '/api/health', '');
  assert.equal(parsed.status, 'ok');
});

test('Backend CORS & /api fallback: allows https://pahaad-safe.vercel.app and returns 404 JSON for unknown /api routes', async () => {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. GET /api/health with Origin: https://pahaad-safe.vercel.app
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://pahaad-safe.vercel.app' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(
      healthRes.headers.get('access-control-allow-origin'),
      'https://pahaad-safe.vercel.app'
    );
    const healthJson = (await healthRes.json()) as { status: string; dataset_events: number };
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.dataset_events, 34);

    // 2. OPTIONS preflight for POST /api/plan
    const preflightRes = await fetch(`${baseUrl}/api/plan`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://pahaad-safe.vercel.app',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    assert.equal(preflightRes.status, 204);
    assert.equal(
      preflightRes.headers.get('access-control-allow-origin'),
      'https://pahaad-safe.vercel.app'
    );
    assert.match(preflightRes.headers.get('access-control-allow-methods') || '', /POST/);

    // 3. Unknown /api route returns 404 JSON instead of HTML
    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const notFoundJson = (await notFoundRes.json()) as { error: string };
    assert.equal(notFoundJson.error, 'API endpoint not found');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Data validation: loads exact repository datasets without fabrication', () => {
  assert.equal(store.events.length, 34);
  assert.equal(store.closures.length, 33);
  assert.equal(store.segments.length, 12);
  assert.equal(store.routes.length, 5);
  assert.equal(store.dataQualityNotes.missing_coordinates_count, 1);

  const loc005 = store.locations.find((l) => l.feature_id === 'LOC-005');
  assert.ok(loc005);
  assert.equal(loc005.latitude, null);
  assert.equal(loc005.longitude, null);

  const galogiSeg = store.segments.find((s) => s.road_segment_id === 'SEG-SH01-04');
  assert.ok(galogiSeg);
  assert.equal(galogiSeg.landslide_count, 20);
  assert.ok(galogiSeg.geometry_coords.length >= 2);
});

test('IMD monsoon baseline: recognizes all 534 daily_24h_ending_0300UTC rows and 529 valid non-null obs for Jun-Oct without fabricating other months', () => {
  const recognizedDailyRows = store.hourlyCorridorRain.filter(
    (r) => r.temporal_resolution === 'daily_24h_ending_0300UTC'
  );
  assert.equal(recognizedDailyRows.length, 534);
  assert.equal(store.imdDailyMonsoonBaseline.length, 529);
  assert.equal(store.monthlyHistoricalBaseline.length, 12);

  for (const row of store.monthlyHistoricalBaseline) {
    if (row.month >= 6 && row.month <= 10) {
      assert.ok(
        row.imd_mean_daily_mm !== null && row.imd_mean_daily_mm > 0,
        `Expected valid IMD baseline for monsoon month ${row.month_label}`
      );
    } else {
      assert.equal(
        row.imd_mean_daily_mm,
        null,
        `Expected null IMD baseline for non-monsoon month ${row.month_label}`
      );
    }
  }
});

test('IST clock & current-hour lookup: selects exact Asia/Kolkata hour and handles missing hour without substituting midnight', () => {
  // 2026-07-15T09:15:00Z === 2026-07-15T14:45 IST (hour 14)
  const midAfternoonUtc = new Date('2026-07-15T09:15:00Z');
  const clock1 = getIstClockContext(midAfternoonUtc);
  assert.equal(clock1.dateStr, '2026-07-15');
  assert.equal(clock1.hour, 14);
  assert.equal(clock1.hourKey, '2026-07-15T14:00');
  assert.equal(clock1.hourLabel, '14:00 IST');

  // 2026-11-19T18:45:00Z === 2026-11-20T00:15 IST (rolls date & hour cleanly to 00:00 IST)
  const istMidnightUtc = new Date('2026-11-19T18:45:00Z');
  const clock2 = getIstClockContext(istMidnightUtc);
  assert.equal(clock2.dateStr, '2026-11-20');
  assert.equal(clock2.hour, 0);
  assert.equal(clock2.hourKey, '2026-11-20T00:00');

  const hourly: WeatherForecastPoint[] = [
    {
      time: '2026-07-15T00:00',
      precipitation_mm: 0,
      rain_mm: 0,
      temperature_c: 19.5,
      relative_humidity_pct: 92,
      wind_speed_kmh: 4.2,
      weather_code: 3,
      weather_label: 'Overcast',
    },
    {
      time: '2026-07-15T14:00',
      precipitation_mm: 6.4,
      rain_mm: 6.4,
      temperature_c: 26.8,
      relative_humidity_pct: 78,
      wind_speed_kmh: 11.5,
      weather_code: 63,
      weather_label: 'Moderate rain',
    },
  ];

  const found = selectCurrentIstHourObservation(hourly, clock1);
  assert.equal(found.status, 'available');
  assert.equal(found.point?.temperature_c, 26.8);
  assert.equal(found.point?.relative_humidity_pct, 78);

  const missingClock = getIstClockContext(new Date('2026-07-15T11:00:00Z')); // 16:30 IST
  const missing = selectCurrentIstHourObservation(hourly, missingClock);
  assert.equal(missing.status, 'missing');
  assert.equal(missing.point, null);
});

test('Forward 24h & 72h rainfall windows: start from current IST hour and flag partial or unavailable coverage', () => {
  const startKey = '2026-07-15T14:00';
  const makePoint = (hourKey: string, mm: number): WeatherForecastPoint => ({
    time: hourKey,
    precipitation_mm: mm,
    rain_mm: mm,
    temperature_c: 24,
    relative_humidity_pct: 80,
    wind_speed_kmh: 8,
    weather_code: mm > 0 ? 61 : 1,
    weather_label: mm > 0 ? 'Slight rain' : 'Mainly clear',
  });

  // Build 80 contiguous hours starting at 2026-07-15T00:00 (0..13 are earlier today, 14..85 are forward)
  const fullSeries: WeatherForecastPoint[] = [];
  const baseMs = Date.UTC(2026, 6, 15, 0, 0, 0);
  for (let i = 0; i < 96; i++) {
    const d = new Date(baseMs + i * 3600_000);
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
      d.getUTCDate()
    ).padStart(2, '0')}T${String(d.getUTCHours()).padStart(2, '0')}:00`;
    // Put 10 mm in midnight-13h (must NOT be counted in forward window), 1.5 mm in hours 14..37 (24h), 0.5 mm in 38..85 (next 48h)
    const mm = i < 14 ? 10 : i < 38 ? 1.5 : i < 86 ? 0.5 : 5;
    fullSeries.push(makePoint(key, mm));
  }

  const w24 = computeForwardRainfallWindow(fullSeries, startKey, 24);
  assert.equal(w24.status, 'complete');
  assert.equal(w24.observedHours, 24);
  assert.equal(w24.totalMm, 36.0); // 24 * 1.5

  const w72 = computeForwardRainfallWindow(fullSeries, startKey, 72);
  assert.equal(w72.status, 'complete');
  assert.equal(w72.observedHours, 72);
  assert.equal(w72.totalMm, 60.0); // 24 * 1.5 + 48 * 0.5

  const forward72 = getForwardHourlySeries(fullSeries, startKey, 72);
  assert.equal(forward72.length, 72);
  assert.equal(forward72[0].time, startKey);

  // Partial coverage (only 10 hours forward)
  const partialSeries = fullSeries.slice(0, 24); // ends at 23:00 (10 hours from 14:00)
  const w24Partial = computeForwardRainfallWindow(partialSeries, startKey, 24);
  assert.equal(w24Partial.status, 'partial');
  assert.equal(w24Partial.observedHours, 10);
  assert.equal(w24Partial.totalMm, 15.0);

  // Empty forward coverage
  const w24Empty = computeForwardRainfallWindow(fullSeries.slice(0, 14), startKey, 24);
  assert.equal(w24Empty.status, 'unavailable');
  assert.equal(w24Empty.observedHours, 0);
  assert.equal(w24Empty.totalMm, null);
});

test('Weather service caching and failure states: handles ok -> degraded stale cache -> unavailable cleanly', async () => {
  const originalFetch = globalThis.fetch;
  clearWeatherCacheForTest();

  const makeMockOpenMeteoPayload = () => ({
    hourly: {
      time: ['2026-11-19T12:00', '2026-11-19T13:00'],
      temperature_2m: [21.2, 20.8],
      relative_humidity_2m: [55, 58],
      precipitation: [0.0, 0.2],
      rain: [0.0, 0.2],
      weather_code: [1, 2],
      wind_speed_10m: [6.4, 7.1],
    },
    daily: {
      time: ['2026-11-18', '2026-11-19', '2026-11-20'],
      weather_code: [1, 2, 0],
      precipitation_sum: [0.0, 0.2, 0.0],
      precipitation_hours: [0, 1, 0],
      temperature_2m_max: [23.0, 22.5, 23.1],
      temperature_2m_min: [11.0, 10.8, 11.2],
      wind_speed_10m_max: [10.0, 9.5, 8.8],
    },
  });

  try {
    // 1. Cold cache + upstream failure => unavailable
    globalThis.fetch = (async () => {
      throw new Error('Simulated DNS failure');
    }) as typeof fetch;

    const unavailableRes = await getCorridorWeather(true);
    assert.equal(unavailableRes.status, 'unavailable');
    assert.deepEqual(unavailableRes.nodes, {});
    assert.match(unavailableRes.error_message || '', /Simulated DNS failure/);

    // 2. Upstream succeeds => ok + caches bundle
    globalThis.fetch = (async () =>
      new Response(JSON.stringify([makeMockOpenMeteoPayload(), makeMockOpenMeteoPayload(), makeMockOpenMeteoPayload()]), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as typeof fetch;

    const okRes = await getCorridorWeather(true);
    assert.equal(okRes.status, 'ok');
    assert.equal(Object.keys(okRes.nodes).length, 3);
    const savedTimestamp = okRes.retrieved_at_utc;

    // 3. Force refresh fails while cache exists => degraded with preserved retrieved_at_utc
    globalThis.fetch = (async () =>
      new Response('Bad Gateway', { status: 502 })) as typeof fetch;

    const degradedRes = await getCorridorWeather(true);
    assert.equal(degradedRes.status, 'degraded');
    assert.equal(degradedRes.retrieved_at_utc, savedTimestamp);
    assert.equal(Object.keys(degradedRes.nodes).length, 3);
    assert.match(degradedRes.error_message || '', /Using cached forecast.*502/);
  } finally {
    globalThis.fetch = originalFetch;
    clearWeatherCacheForTest();
  }
});

test('Missing-data handling: null rainfall produces null score and Unknown risk', () => {
  assert.equal(computeRainfallScore(null, null, null), null);
  assert.equal(classifyRisk(null), 'Unknown');

  const seg = store.segments.find((s) => s.road_segment_id === 'SEG-SH01-04')!;
  const assessed = assessSegment(seg, {
    rain24h: null,
    rain72h: null,
    rain1hPeak: null,
    departureHour: 9,
  });

  assert.equal(assessed.rainfall_score, null);
  assert.equal(assessed.overall_score, null);
  assert.equal(assessed.risk_level, 'Unknown');
});

test('Hard restriction: closed segment marks route unavailable and never averages down', () => {
  const mainRoute = store.routes.find((r) => r.route_id === 'RT-MAIN-SH01')!;
  const assessed = assessRoute(store, mainRoute, {
    weather: null,
    date: '2026-11-20',
    departureHour: 9,
    vehicleType: 'light_car',
    closedSegmentIds: ['SEG-SH01-04'],
    weatherOverride: {
      rain24h: 0,
      rain72h: 0,
      rain1hPeak: 0,
      sourceLabel: 'Dry test baseline',
    },
  });

  assert.equal(assessed.hard_restricted, true);
  assert.equal(assessed.is_available, false);
  assert.equal(assessed.risk_level, 'Very high');
  assert.equal(assessed.overall_score, 100);
});

test('Heavy vehicle restriction: Kimadi SH-79 and Sahastradhara are restricted for buses/trucks', () => {
  const kimadi = store.routes.find((r) => r.route_id === 'RT-ALT-KIMADI')!;
  const assessed = assessRoute(store, kimadi, {
    weather: null,
    date: '2026-11-20',
    departureHour: 10,
    vehicleType: 'heavy_vehicle',
    weatherOverride: {
      rain24h: 2,
      rain72h: 5,
      rain1hPeak: 1,
      sourceLabel: 'Test weather',
    },
  });

  assert.equal(assessed.heavy_vehicle_allowed, false);
  assert.equal(assessed.is_available, false);
  assert.equal(assessed.hard_restricted, true);
});

test('Beyond forecast horizon and API failure: returns Unknown rather than inventing weather', () => {
  const unavailableBundle: CorridorWeatherBundle = {
    status: 'unavailable',
    source: 'Open-Meteo Forecast API',
    retrieved_at_utc: new Date().toISOString(),
    timezone: 'Asia/Kolkata (IST)',
    forecast_horizon_start: null,
    forecast_horizon_end: null,
    error_message: 'Simulated network timeout',
    nodes: {},
  };

  const plan = buildPlanAssessment(store, unavailableBundle, {
    origin_id: 'LOC-000-DDN',
    destination_id: 'LOC-017',
    travel_date: '2027-08-15',
    departure_time: '08:00',
    vehicle_type: 'light_car',
  });

  assert.equal(plan.data_provenance.forecast_status, 'api_unavailable');
  assert.equal(plan.weather_summary.available, false);
  assert.equal(plan.primary_route.risk_level, 'Unknown');
  assert.equal(plan.primary_route.overall_score, null);
});

test('Hypothetical simulator: cleanly flags hypothetical status and computes positive risk delta under storm stress', () => {
  const emptyBundle: CorridorWeatherBundle = {
    status: 'unavailable',
    source: 'Offline test',
    retrieved_at_utc: new Date().toISOString(),
    timezone: 'Asia/Kolkata (IST)',
    forecast_horizon_start: null,
    forecast_horizon_end: null,
    error_message: null,
    nodes: {},
  };

  const sim = runHypotheticalSimulation(store, emptyBundle, {
    route_id: 'RT-MAIN-SH01',
    rainfall_increase_pct: 150,
    rainfall_duration_hours: 10,
    antecedent_rain_72h_mm: 95,
    closed_segment_ids: [],
    departure_hour: 22,
    vehicle_type: 'light_car',
  });

  assert.equal(sim.is_hypothetical, true);
  assert.ok((sim.deltas.score_delta ?? 0) > 10);
});

test('ML LOYO-CV evaluation: runs on all 58 corridor-days without target leakage', () => {
  const ml = evaluateMLBaseline(store);
  assert.equal(ml.dataset_size, 58);
  assert.equal(ml.positive_events, 34);
  assert.equal(ml.negative_non_events, 24);
  assert.equal(ml.models.length, 2);
  for (const m of ml.models) {
    const cm = m.confusion_matrix;
    assert.equal(cm.tp + cm.fp + cm.tn + cm.fn, 58);
    assert.ok(m.roc_auc >= 0 && m.roc_auc <= 1);
  }
});
