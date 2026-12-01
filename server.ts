import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { getDataStore } from './src/server/dataStore.js';
import { evaluateMLBaseline } from './src/server/mlEvaluator.js';
import {
  ACADEMIC_DISCLAIMER,
  assessRoute,
  buildCalendarExplorer,
  buildPlanAssessment,
  runHypotheticalSimulation,
} from './src/server/riskEngine.js';
import { CORRIDOR_NODES, getCorridorWeather, ingestRelayedForecast } from './src/server/weatherService.js';
import type {
  PlanRequest,
  SimulationRequest,
  VehicleType,
} from './src/types/pahaadsafe.js';

const DEFAULT_ALLOWED_ORIGINS = [
  'https://pahaad-safe.vercel.app',
  'https://pahaadsafe.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
];

function buildAllowedOrigins(): { allowAll: boolean; origins: Set<string> } {
  const envRaw = process.env.CORS_ORIGINS || '';
  const extra = envRaw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowAll = extra.includes('*');
  const origins = new Set(DEFAULT_ALLOWED_ORIGINS);
  for (const o of extra) {
    if (o !== '*') origins.add(o);
  }
  if (process.env.APP_URL) {
    const appOrigin = process.env.APP_URL.trim().replace(/\/+$/, '');
    if (appOrigin && appOrigin !== 'MY_APP_URL') {
      origins.add(appOrigin);
    }
  }
  return { allowAll, origins };
}

export function createApp() {
  const app = express();
  const { allowAll, origins: allowedOrigins } = buildAllowedOrigins();

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      const normalizedOrigin = origin.replace(/\/+$/, '');
      if (allowAll || allowedOrigins.has(normalizedOrigin)) {
        res.setHeader('Access-Control-Allow-Origin', allowAll ? '*' : origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use(express.json({ limit: '1mb' }));

  const store = getDataStore();
  const mlReport = evaluateMLBaseline(store);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'PahaadSafe API',
      dataset_events: store.events.length,
      dataset_closures: store.closures.length,
      dataset_segments: store.segments.length,
      dataset_routes: store.routes.length,
    });
  });

  app.get('/api/overview', (_req, res) => {
    const byYearMap = new Map<number, { year: number; landslides: number; closures: number }>();
    for (const ev of store.events) {
      const cur = byYearMap.get(ev.year) || { year: ev.year, landslides: 0, closures: 0 };
      cur.landslides++;
      byYearMap.set(ev.year, cur);
    }
    for (const cl of store.closures) {
      const y = Number(cl.closure_start_local.slice(0, 4)) || 0;
      if (!y) continue;
      const cur = byYearMap.get(y) || { year: y, landslides: 0, closures: 0 };
      cur.closures++;
      byYearMap.set(y, cur);
    }
    const yearTrend = Array.from(byYearMap.values()).sort((a, b) => a.year - b.year);

    const monthNames = [
      '',
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const monthTrend = Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      const evs = store.events.filter((e) => e.month === m);
      const cls = store.closures.filter(
        (c) => Number(c.closure_start_local.slice(5, 7)) === m
      );
      return {
        month: m,
        label: monthNames[m],
        landslides: evs.length,
        closures: cls.length,
      };
    });

    const segmentRanking = store.segments
      .filter((s) => s.landslide_count > 0 || s.closure_count > 0)
      .map((s) => ({
        road_segment_id: s.road_segment_id,
        segment_name: s.segment_name,
        length_km: s.length_km,
        landslides: s.landslide_count,
        closures: s.closure_count,
        baseline_static_score: s.baseline_static_score,
      }))
      .sort((a, b) => b.landslides - a.landslides);

    const categoryMap = new Map<string, number>();
    for (const ev of store.events) {
      categoryMap.set(
        ev.event_category,
        (categoryMap.get(ev.event_category) || 0) + 1
      );
    }
    const incidentDistribution = Array.from(categoryMap.entries())
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);

    // Historical monsoon rainfall yearly comparison (IMD WMO 42111 Jun–Sep totals + max daily)
    const imdByYear = new Map<number, { year: number; total_mm: number; max_daily_mm: number; obs_days: number }>();
    for (const d of store.imdDailyMonsoonBaseline) {
      const cur = imdByYear.get(d.year) || {
        year: d.year,
        total_mm: 0,
        max_daily_mm: 0,
        obs_days: 0,
      };
      cur.total_mm = Number((cur.total_mm + d.rain_mm).toFixed(1));
      if (d.rain_mm > cur.max_daily_mm) cur.max_daily_mm = d.rain_mm;
      cur.obs_days++;
      imdByYear.set(d.year, cur);
    }
    const historicalRainfallTrend = Array.from(imdByYear.values()).sort(
      (a, b) => a.year - b.year
    );

    const topSegment = segmentRanking[0] || null;

    res.json({
      disclaimer: ACADEMIC_DISCLAIMER,
      summary: {
        total_landslide_events: store.events.length,
        total_road_closures: store.closures.length,
        total_road_segments: store.segments.length,
        available_routes_count: store.routes.length,
        verified_alternate_routes_count: store.routes.filter(
          (r) => r.route_id !== 'RT-MAIN-SH01' && r.osm_connectivity_verified
        ).length,
        most_affected_segment: topSegment,
        date_span: store.dataQualityNotes.date_span,
        control_dates_count: store.dataQualityNotes.total_control_dates,
        hourly_observations_count: store.dataQualityNotes.total_hourly_observations,
      },
      year_trend: yearTrend,
      month_trend: monthTrend,
      segment_ranking: segmentRanking,
      incident_distribution: incidentDistribution,
      historical_rainfall_trend: historicalRainfallTrend,
      data_quality: store.dataQualityNotes,
    });
  });

  app.get('/api/corridor/locations', (_req, res) => {
    res.json({
      locations: store.locations,
      nodes: CORRIDOR_NODES,
    });
  });

  app.get('/api/segments', async (req, res) => {
    const includeLiveWeather = req.query.live !== 'false';
    const weather = includeLiveWeather ? await getCorridorWeather() : null;
    const todayIst = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });

    const enrichedSegments = store.segments.map((seg) => {
      const nodeDaily = weather?.nodes[seg.primary_rainfall_node]?.daily.find(
        (d) => d.date === todayIst
      );
      const rain24 = nodeDaily ? nodeDaily.precipitation_sum_mm : null;
      const rain72 = nodeDaily ? nodeDaily.rain_72h_rolling_mm : null;
      return {
        ...seg,
        today_rain_24h_mm: rain24,
        today_rain_72h_mm: rain72,
      };
    });

    res.json({
      segments: enrichedSegments,
      events: store.events,
      closures: store.closures,
      locations: store.locations,
      routes: store.routes,
      weather_retrieved_at_utc: weather?.retrieved_at_utc || null,
      weather_status: weather?.status || 'unavailable',
    });
  });

  app.get('/api/routes', async (req, res) => {
    const weather = await getCorridorWeather();
    const todayIst = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : todayIst;
    const vehicleType = (req.query.vehicleType as VehicleType) || 'light_car';
    const depHour = Number(req.query.departureHour ?? 8);

    const assessments = store.routes.map((rt) =>
      assessRoute(store, rt, {
        weather,
        date,
        departureHour: Number.isFinite(depHour) ? depHour : 8,
        vehicleType,
      })
    );

    res.json({
      date,
      vehicle_type: vehicleType,
      weather_status: weather.status,
      forecast_horizon_end: weather.forecast_horizon_end,
      routes: store.routes,
      assessments,
    });
  });

  app.post('/api/plan', async (req, res) => {
    const body = req.body as Partial<PlanRequest>;
    if (!body.origin_id || !body.destination_id || !body.travel_date || !body.departure_time) {
      res.status(400).json({
        error: 'Missing required fields: origin_id, destination_id, travel_date, departure_time.',
      });
      return;
    }
    if (body.origin_id === body.destination_id) {
      res.status(400).json({
        error: 'Origin and destination must be different corridor locations.',
      });
      return;
    }

    const planReq: PlanRequest = {
      origin_id: body.origin_id,
      destination_id: body.destination_id,
      travel_date: body.travel_date,
      departure_time: body.departure_time,
      vehicle_type: body.vehicle_type || 'light_car',
      return_date: body.return_date || undefined,
    };

    const weather = await getCorridorWeather();
    const result = buildPlanAssessment(store, weather, planReq);
    res.json(result);
  });

  app.get('/api/explorer/calendar', async (req, res) => {
    const weather = await getCorridorWeather();
    const todayIst = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const defaultEnd =
      weather.forecast_horizon_end ||
      new Date(Date.now() + 14 * 86400_000).toLocaleDateString('en-CA', {
        timeZone: 'Asia/Kolkata',
      });

    const startDate =
      typeof req.query.startDate === 'string' && req.query.startDate
        ? req.query.startDate
        : todayIst;
    const endDate =
      typeof req.query.endDate === 'string' && req.query.endDate
        ? req.query.endDate
        : defaultEnd;

    const preferredStartHour = Math.max(0, Math.min(22, Number(req.query.preferredStartHour ?? 6)));
    const preferredEndHour = Math.max(
      preferredStartHour + 1,
      Math.min(23, Number(req.query.preferredEndHour ?? 18))
    );

    const result = buildCalendarExplorer(store, weather, {
      startDate,
      endDate,
      preferredStartHour,
      preferredEndHour,
    });

    res.json({
      weather_status: weather.status,
      retrieved_at_utc: weather.retrieved_at_utc,
      ...result,
    });
  });

  app.get('/api/weather', async (req, res) => {
    const force = req.query.refresh === 'true';
    const weather = await getCorridorWeather(force);

    // Historical rainfall vs landslide correlation from historical_rainfall_event_windows.csv
    const ifsWindows = store.rainfallWindows
      .filter((r) => r.source.includes('ECMWF IFS'))
      .map((r) => ({
        record_id: r.record_id,
        date: r.date,
        record_type: r.record_type,
        rain_1h_mm: r.rain_1h_mm ?? 0,
        rain_6h_mm: r.rain_6h_mm ?? 0,
        rain_24h_mm: r.rain_24h_mm ?? 0,
        rain_72h_mm: r.rain_72h_mm ?? 0,
      }));

    const istDateStr = new Date().toLocaleDateString('en-CA', {
      timeZone: 'Asia/Kolkata',
    });
    const currentMonth = Number(istDateStr.slice(5, 7));
    const monthBaseline = store.monthlyHistoricalBaseline.find(
      (m) => m.month === currentMonth
    );

    res.json({
      forecast: weather,
      monthly_historical_baseline: store.monthlyHistoricalBaseline,
      current_month_baseline: monthBaseline || null,
      historical_event_vs_control_windows: ifsWindows,
      imd_daily_monsoon_count: store.imdDailyMonsoonBaseline.length,
      source_inventory: store.rainfallSourceInventory,
    });
  });

  // Browser relay fallback: see ingestRelayedForecast in src/server/weatherService.ts.
  app.post('/api/weather/relay', (req, res) => {
    const result = ingestRelayedForecast(req.body);
    if (!result.accepted && result.invalid) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  });

  app.get('/api/historical', (req, res) => {
    const yearFilter = req.query.year ? Number(req.query.year) : null;
    const monthFilter = req.query.month ? Number(req.query.month) : null;
    const segmentFilter =
      typeof req.query.segment === 'string' && req.query.segment !== 'ALL'
        ? req.query.segment
        : null;
    const categoryFilter =
      typeof req.query.category === 'string' && req.query.category !== 'ALL'
        ? req.query.category
        : null;

    const filteredEvents = store.events.filter((ev) => {
      if (yearFilter && ev.year !== yearFilter) return false;
      if (monthFilter && ev.month !== monthFilter) return false;
      if (segmentFilter && ev.road_segment_id !== segmentFilter) return false;
      if (categoryFilter && ev.event_category !== categoryFilter) return false;
      return true;
    });

    const filteredEventIds = new Set(filteredEvents.map((e) => e.event_id));
    const filteredClosures = store.closures.filter((cl) => {
      if (segmentFilter && cl.road_segment_id !== segmentFilter) return false;
      if (yearFilter || monthFilter || categoryFilter) {
        return filteredEventIds.has(cl.event_id);
      }
      return true;
    });

    // Month-year heatmap matrix (2023-2026 x Jun-Oct + rest)
    const years = [2023, 2024, 2025, 2026];
    const seasonalityMatrix = years.map((yr) => {
      const row: Record<string, number | string> = { year: String(yr) };
      for (let m = 1; m <= 12; m++) {
        row[`m${m}`] = filteredEvents.filter(
          (e) => e.year === yr && e.month === m
        ).length;
      }
      return row;
    });

    // Closure duration buckets
    const durationBuckets = [
      { bucket: '<= 2 hrs', count: 0 },
      { bucket: '2–12 hrs', count: 0 },
      { bucket: '12–48 hrs', count: 0 },
      { bucket: '> 48 hrs', count: 0 },
      { bucket: 'Duration unverified (null)', count: 0 },
    ];
    for (const cl of filteredClosures) {
      const d = cl.confirmed_duration_hours;
      if (d === null) durationBuckets[4].count++;
      else if (d <= 2) durationBuckets[0].count++;
      else if (d <= 12) durationBuckets[1].count++;
      else if (d <= 48) durationBuckets[2].count++;
      else durationBuckets[3].count++;
    }

    const availableCategories = Array.from(
      new Set(store.events.map((e) => e.event_category))
    ).sort();

    res.json({
      events: filteredEvents.sort((a, b) => a.event_date.localeCompare(b.event_date)),
      closures: filteredClosures,
      seasonality_matrix: seasonalityMatrix,
      duration_buckets: durationBuckets,
      available_years: years,
      available_categories: availableCategories,
      segments: store.segments,
      limitation_note:
        'Documented incidents reflect verified media, PWD, and disaster logs (2023–2026). Absence of a documented event does not mean zero incidents occurred.',
    });
  });

  app.post('/api/simulate', async (req, res) => {
    const body = req.body as Partial<SimulationRequest>;
    const weather = await getCorridorWeather();
    const simReq: SimulationRequest = {
      route_id: body.route_id || 'RT-MAIN-SH01',
      rainfall_increase_pct: Number(body.rainfall_increase_pct ?? 50),
      rainfall_duration_hours: Number(body.rainfall_duration_hours ?? 6),
      antecedent_rain_72h_mm: Number(body.antecedent_rain_72h_mm ?? 45),
      closed_segment_ids: Array.isArray(body.closed_segment_ids)
        ? body.closed_segment_ids
        : [],
      departure_hour: Number(body.departure_hour ?? 8),
      vehicle_type: body.vehicle_type || 'light_car',
    };

    const result = runHypotheticalSimulation(store, weather, simReq);
    res.json(result);
  });

  app.get('/api/methodology', (_req, res) => {
    res.json({
      disclaimer: ACADEMIC_DISCLAIMER,
      risk_weights: [
        {
          factor: 'Landslide susceptibility',
          weight_pct: 35,
          basis: 'Log-scaled event density per km from 34 verified corridor events (2023–2026).',
        },
        {
          factor: 'Forecast rainfall exposure',
          weight_pct: 30,
          basis: '24h accumulation (45%), 72h rolling antecedent total (35%), and peak 1h intensity (20%) calibrated against ECMWF IFS 9km corridor events.',
        },
        {
          factor: 'Historical road disruption',
          weight_pct: 20,
          basis: 'Confirmed road closure frequency and full-closure incidence from 33 documented SH-01 & alternate route shutdowns.',
        },
        {
          factor: 'Road vulnerability',
          weight_pct: 15,
          basis: 'PWD & OSM structural profile (single-lane stretches, unmetalled tracks, Bailey bridge bottlenecks, active subsidence).',
        },
      ],
      hard_restrictions: [
        'Confirmed or simulated road closures force route status to Unavailable / Hard Restricted rather than averaging into a numeric risk score.',
        'Heavy vehicles are barred on SH-79 Kimadi (single-lane, no crash barriers) and Sahastradhara/Maldevta–Suwakholi unmetalled track.',
        'Forecast dates outside Open-Meteo 14-day horizon are classified Unknown; missing data is never silently treated as zero.',
      ],
      ml_evaluation: mlReport,
      rainfall_sources: store.rainfallSourceInventory,
      route_sources: store.alternativeRouteInventory,
      data_quality: store.dataQualityNotes,
    });
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const PORT = Number(process.env.PORT || 3000);

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(indexHtmlPath);
      });
    } else {
      app.get('/', (_req, res) => {
        res.json({
          status: 'ok',
          service: 'PahaadSafe API',
          health: '/api/health',
        });
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PahaadSafe server listening on http://0.0.0.0:${PORT}`);
  });
}

// Only start listening when executed directly (allows unit-testing createApp cleanly)
const isDirectRun =
  process.argv[1] &&
  (process.argv[1].endsWith('server.ts') || process.argv[1].endsWith('server.js'));

if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start PahaadSafe server:', err);
    process.exit(1);
  });
}
