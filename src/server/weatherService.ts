import type {
  CorridorWeatherBundle,
  DailyWeatherSummary,
  WeatherForecastPoint,
} from '../types/pahaadsafe.js';
import { buildCorridorForecastUrl } from '../lib/openMeteoRequest.js';

interface CorridorNodeMeta {
  node_id: string;
  label: string;
  latitude: number;
  longitude: number;
  elevation_label: string;
}

export const CORRIDOR_NODES: CorridorNodeMeta[] = [
  {
    node_id: 'CORR_LOWER_SHIVMANDIR',
    label: 'Lower Corridor (Shiv Mandir / Kuthal Gate)',
    latitude: 30.4124,
    longitude: 78.0805,
    elevation_label: '~980–1,250 m',
  },
  {
    node_id: 'CORR_MID_GALOGI',
    label: 'Mid Corridor (Kolukhet / Galogi Slide Zone)',
    latitude: 30.4225,
    longitude: 78.0724,
    elevation_label: '~1,420–1,650 m',
  },
  {
    node_id: 'CORR_UPPER_JPBEND',
    label: 'Upper Corridor (JP Bend / Mussoorie Ridge)',
    latitude: 30.4491,
    longitude: 78.0821,
    elevation_label: '~1,850–2,020 m',
  },
];

export function decodeWmoWeatherCode(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog / depositing rime fog';
  if (code >= 51 && code <= 55) return 'Drizzle';
  if (code >= 56 && code <= 57) return 'Freezing drizzle';
  if (code === 61) return 'Slight rain';
  if (code === 63) return 'Moderate rain';
  if (code === 65) return 'Heavy rain';
  if (code >= 66 && code <= 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snow / ice grains';
  if (code === 80) return 'Slight rain showers';
  if (code === 81) return 'Moderate rain showers';
  if (code === 82) return 'Violent rain showers';
  if (code >= 95) return 'Thunderstorm';
  return `Weather code ${code}`;
}

interface OpenMeteoSingleResponse {
  hourly?: {
    time: string[];
    temperature_2m: number[];
    relative_humidity_2m: number[];
    precipitation: number[];
    rain: number[];
    weather_code: number[];
    wind_speed_10m: number[];
  };
  daily?: {
    time: string[];
    weather_code: number[];
    precipitation_sum: number[];
    precipitation_hours: number[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    wind_speed_10m_max: number[];
  };
}

let cachedWeather: { expiresAt: number; bundle: CorridorWeatherBundle } | null = null;
let failureCache: { until: number; bundle: CorridorWeatherBundle } | null = null;
const CACHE_TTL_MS = 15 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 60 * 1000; // do not hammer Open-Meteo after a failure
const MAX_ATTEMPTS = 3;
const REQUEST_TIMEOUT_MS = 15000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Retries only on HTTP 429 / 5xx (rate limit or upstream trouble). Thrown network errors are not retried.
async function fetchWithRetry(url: string): Promise<Response> {
  for (let attempt = 1; ; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: controller.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_ATTEMPTS) {
        const retryAfter = Number(res.headers?.get?.('retry-after'));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter, 5) * 1000 : 1500 * attempt);
        continue;
      }
      return res;
    } finally {
      clearTimeout(timer);
    }
  }
}

type NodeWeather = {
  node: CorridorNodeMeta;
  hourly: WeatherForecastPoint[];
  daily: DailyWeatherSummary[];
};

function parseNodeWeather(node: CorridorNodeMeta, json: OpenMeteoSingleResponse): NodeWeather {
  const h = json.hourly;
  const hourly: WeatherForecastPoint[] = [];
  if (h?.time) {
    for (let i = 0; i < h.time.length; i++) {
      const wCode = h.weather_code?.[i] ?? 0;
      hourly.push({
        time: h.time[i],
        precipitation_mm: Number((h.precipitation?.[i] ?? 0).toFixed(2)),
        rain_mm: Number((h.rain?.[i] ?? h.precipitation?.[i] ?? 0).toFixed(2)),
        temperature_c: Number((h.temperature_2m?.[i] ?? 0).toFixed(1)),
        relative_humidity_pct: Math.round(h.relative_humidity_2m?.[i] ?? 0),
        wind_speed_kmh: Number((h.wind_speed_10m?.[i] ?? 0).toFixed(1)),
        weather_code: wCode,
        weather_label: decodeWmoWeatherCode(wCode),
      });
    }
  }

  const d = json.daily;
  const daily: DailyWeatherSummary[] = [];
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  if (d?.time) {
    for (let i = 0; i < d.time.length; i++) {
      const pSum = Number((d.precipitation_sum?.[i] ?? 0).toFixed(2));
      const pPrev1 = i >= 1 ? d.precipitation_sum?.[i - 1] ?? 0 : 0;
      const pPrev2 = i >= 2 ? d.precipitation_sum?.[i - 2] ?? 0 : 0;
      const rain72h = Number((pSum + pPrev1 + pPrev2).toFixed(2));
      const wCode = d.weather_code?.[i] ?? 0;
      const dateStr = d.time[i];
      daily.push({
        date: dateStr,
        precipitation_sum_mm: pSum,
        precipitation_hours: Number((d.precipitation_hours?.[i] ?? 0).toFixed(1)),
        temp_max_c: Number((d.temperature_2m_max?.[i] ?? 0).toFixed(1)),
        temp_min_c: Number((d.temperature_2m_min?.[i] ?? 0).toFixed(1)),
        wind_max_kmh: Number((d.wind_speed_10m_max?.[i] ?? 0).toFixed(1)),
        weather_code: wCode,
        weather_label: decodeWmoWeatherCode(wCode),
        rain_72h_rolling_mm: rain72h,
        is_past_observation_window: dateStr < todayIst,
      });
    }
  }

  return { node, hourly, daily };
}

// One HTTP request for all corridor nodes: Open-Meteo accepts comma-separated
// coordinates and returns a JSON list in the same order. Three requests per
// refresh from Render's shared IP were what triggered HTTP 429.
async function fetchAllNodesWeather(nodes: CorridorNodeMeta[]): Promise<NodeWeather[]> {
  const url = buildCorridorForecastUrl();
  const res = await fetchWithRetry(url);
  if (!res.ok) {
    throw new Error(`Open-Meteo HTTP ${res.status}`);
  }
  const json = (await res.json()) as OpenMeteoSingleResponse | OpenMeteoSingleResponse[];
  const list = Array.isArray(json) ? json : [json];
  if (list.length !== nodes.length) {
    throw new Error(
      `Open-Meteo returned ${list.length} location(s), expected ${nodes.length}`
    );
  }
  return nodes.map((node, i) => parseNodeWeather(node, list[i]));
}

function buildOkBundle(results: NodeWeather[], source: string): CorridorWeatherBundle {
  const nodes: CorridorWeatherBundle['nodes'] = {};
  for (const r of results) {
    nodes[r.node.node_id] = {
      ...r.node,
      hourly: r.hourly,
      daily: r.daily,
    };
  }

  const midDaily = nodes['CORR_MID_GALOGI']?.daily || [];
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const futureOrToday = midDaily.filter((d) => d.date >= todayIst);
  const horizonStart = midDaily.length > 0 ? midDaily[0].date : null;
  const horizonEnd =
    futureOrToday.length > 0
      ? futureOrToday[futureOrToday.length - 1].date
      : midDaily.length > 0
        ? midDaily[midDaily.length - 1].date
        : null;

  return {
    status: 'ok',
    source,
    retrieved_at_utc: new Date().toISOString(),
    timezone: 'Asia/Kolkata (IST)',
    forecast_horizon_start: horizonStart,
    forecast_horizon_end: horizonEnd,
    error_message: null,
    nodes,
  };
}

export async function getCorridorWeather(forceRefresh = false): Promise<CorridorWeatherBundle> {
  const now = Date.now();
  if (!forceRefresh && cachedWeather && now < cachedWeather.expiresAt) {
    return cachedWeather.bundle;
  }
  if (!forceRefresh && failureCache && now < failureCache.until) {
    return failureCache.bundle;
  }

  try {
    const results = await fetchAllNodesWeather(CORRIDOR_NODES);
    const bundle = buildOkBundle(
      results,
      'Open-Meteo Forecast API (best_match seamless multi-model, Asia/Kolkata)'
    );

    cachedWeather = { expiresAt: now + CACHE_TTL_MS, bundle };
    failureCache = null;
    return bundle;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Open-Meteo request failed';
    let failed: CorridorWeatherBundle;
    if (cachedWeather) {
      failed = {
        ...cachedWeather.bundle,
        status: 'degraded',
        error_message: `Using cached forecast due to upstream error: ${message}`,
      };
    } else failed = {
      status: 'unavailable',
      source: 'Open-Meteo Forecast API',
      retrieved_at_utc: new Date().toISOString(),
      timezone: 'Asia/Kolkata (IST)',
      forecast_horizon_start: null,
      forecast_horizon_end: null,
      error_message: message,
      nodes: {},
    };
    failureCache = { until: now + FAILURE_COOLDOWN_MS, bundle: failed };
    return failed;
  }
}

// ---------------------------------------------------------------------------
// Browser relay fallback.
// Open-Meteo sometimes rate-limits (HTTP 429) the shared outbound IP of the
// free Render instance for hours, while the same request from a visitor's
// browser succeeds. When the server has no fresh forecast, the frontend fetches
// the identical batched request (src/lib/openMeteoRequest.ts) and posts the raw
// Open-Meteo JSON here. It is only accepted after strict shape and range checks,
// only while the server lacks a fresh forecast, and it is labelled as relayed.
// ---------------------------------------------------------------------------

export const RELAYED_SOURCE_LABEL =
  "Open-Meteo Forecast API (relayed by visitor's browser; server was rate-limited)";

const COORD_TOLERANCE_DEG = 0.2; // Open-Meteo snaps coordinates to its model grid

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNumOrNull = (v: unknown) => v === null || isNum(v);

function checkSeries(
  values: unknown,
  length: number,
  min: number,
  max: number,
  name: string
): string | null {
  if (!Array.isArray(values) || values.length !== length) return `${name}: wrong length`;
  for (const v of values) {
    if (!isNumOrNull(v)) return `${name}: non-numeric value`;
    if (isNum(v) && (v < min || v > max)) return `${name}: value ${v} out of range`;
  }
  return null;
}

export function validateRelayedForecast(raw: unknown): string | null {
  if (!Array.isArray(raw)) return 'expected a JSON list of locations';
  if (raw.length !== CORRIDOR_NODES.length) {
    return `expected ${CORRIDOR_NODES.length} locations, got ${raw.length}`;
  }
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  const hourRe = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

  for (let i = 0; i < raw.length; i++) {
    const loc = raw[i] as Record<string, any>;
    const node = CORRIDOR_NODES[i];
    if (!loc || typeof loc !== 'object') return `location ${i}: not an object`;
    if (!isNum(loc.latitude) || Math.abs(loc.latitude - node.latitude) > COORD_TOLERANCE_DEG ||
        !isNum(loc.longitude) || Math.abs(loc.longitude - node.longitude) > COORD_TOLERANCE_DEG) {
      return `location ${i}: coordinates do not match ${node.node_id}`;
    }
    if (loc.timezone !== 'Asia/Kolkata') return `location ${i}: timezone must be Asia/Kolkata`;

    const h = loc.hourly;
    if (!h || !Array.isArray(h.time) || h.time.length < 24 || h.time.length > 24 * 18) {
      return `location ${i}: hourly series missing or wrong size`;
    }
    if (!h.time.every((t: unknown) => typeof t === 'string' && hourRe.test(t))) {
      return `location ${i}: bad hourly timestamps`;
    }
    const n = h.time.length;
    const hourlyErr =
      checkSeries(h.temperature_2m, n, -50, 60, 'temperature_2m') ||
      checkSeries(h.relative_humidity_2m, n, 0, 100, 'relative_humidity_2m') ||
      checkSeries(h.precipitation, n, 0, 300, 'precipitation') ||
      checkSeries(h.rain, n, 0, 300, 'rain') ||
      checkSeries(h.weather_code, n, 0, 99, 'weather_code') ||
      checkSeries(h.wind_speed_10m, n, 0, 300, 'wind_speed_10m');
    if (hourlyErr) return `location ${i}: ${hourlyErr}`;

    const d = loc.daily;
    if (!d || !Array.isArray(d.time) || d.time.length < 7 || d.time.length > 18) {
      return `location ${i}: daily series missing or wrong size`;
    }
    if (!d.time.every((t: unknown) => typeof t === 'string' && dateRe.test(t))) {
      return `location ${i}: bad daily dates`;
    }
    if (!d.time.includes(todayIst)) return `location ${i}: forecast does not cover today (${todayIst})`;
    const m = d.time.length;
    const dailyErr =
      checkSeries(d.weather_code, m, 0, 99, 'daily weather_code') ||
      checkSeries(d.precipitation_sum, m, 0, 1500, 'precipitation_sum') ||
      checkSeries(d.precipitation_hours, m, 0, 24, 'precipitation_hours') ||
      checkSeries(d.temperature_2m_max, m, -50, 60, 'temperature_2m_max') ||
      checkSeries(d.temperature_2m_min, m, -50, 60, 'temperature_2m_min') ||
      checkSeries(d.wind_speed_10m_max, m, 0, 300, 'wind_speed_10m_max');
    if (dailyErr) return `location ${i}: ${dailyErr}`;
  }
  return null;
}

export type RelayResult =
  | { accepted: true; status: 'ok' }
  | { accepted: false; reason: string; invalid: boolean };

export function ingestRelayedForecast(raw: unknown): RelayResult {
  const now = Date.now();
  if (cachedWeather && now < cachedWeather.expiresAt && cachedWeather.bundle.status === 'ok') {
    return { accepted: false, reason: 'server already has a fresh forecast', invalid: false };
  }
  const problem = validateRelayedForecast(raw);
  if (problem) return { accepted: false, reason: problem, invalid: true };

  const list = raw as OpenMeteoSingleResponse[];
  const results = CORRIDOR_NODES.map((node, i) => parseNodeWeather(node, list[i]));
  const bundle = buildOkBundle(results, RELAYED_SOURCE_LABEL);
  cachedWeather = { expiresAt: now + CACHE_TTL_MS, bundle };
  failureCache = null;
  return { accepted: true, status: 'ok' };
}

export function clearWeatherCacheForTest(): void {
  cachedWeather = null;
  failureCache = null;
}
