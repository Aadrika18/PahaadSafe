import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, RefreshCw, XCircle } from 'lucide-react';
import { apiGet } from '../lib/api';
import {
  computeForwardRainfallWindow,
  getForwardHourlySeries,
  getIstClockContext,
  selectCurrentIstHourObservation,
} from '../lib/weatherCalculations';
import type { CorridorWeatherBundle } from '../types/pahaadsafe';

interface WeatherPayload {
  forecast: CorridorWeatherBundle;
  monthly_historical_baseline: {
    month: number;
    month_label: string;
    imd_mean_daily_mm: number | null;
    ifs_event_median_24h_mm: number | null;
    event_count: number;
  }[];
  current_month_baseline: {
    month: number;
    month_label: string;
    imd_mean_daily_mm: number | null;
    ifs_event_median_24h_mm: number | null;
    event_count: number;
  } | null;
  historical_event_vs_control_windows: {
    record_id: string;
    date: string;
    record_type: 'landslide_or_disruption_event' | 'high_rain_non_event' | 'baseline_monsoon_non_event';
    rain_1h_mm: number;
    rain_6h_mm: number;
    rain_24h_mm: number;
    rain_72h_mm: number;
  }[];
  imd_daily_monsoon_count: number;
}

interface DailyChartDatum {
  date: string;
  full_date: string;
  is_today: boolean;
  daily_mm: number;
  cumulative_mm: number;
  rolling_72h_mm: number;
  is_past: boolean;
}

interface HourlyChartDatum {
  time: string;
  full_time: string;
  rain_mm: number;
  temp_c: number;
  humidity: number;
  wind: number;
  weather_label: string;
  is_past: boolean;
  is_current_hour: boolean;
}

interface MonthlyBaselineDatum {
  month: number;
  month_label: string;
  imd_mean_daily_mm: number | null;
  ifs_event_median_24h_mm: number | null;
  event_count: number;
}

function HourlyRainfallTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: HourlyChartDatum }[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const d = payload[0].payload;
  const horizonLabel = d.is_past
    ? 'Past Observation (Open-Meteo recent archive)'
    : d.is_current_hour
      ? 'Forecast Horizon · Current Hour (Open-Meteo)'
      : 'Forecast Horizon (Open-Meteo)';

  return (
    <div className="rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-[#172B21] font-mono-tabular">{d.full_time}</div>
      <div
        className={`mt-0.5 text-[11px] font-medium ${
          d.is_past ? 'text-[#5C6760]' : 'text-[#2E5E46]'
        }`}
      >
        {horizonLabel}
      </div>
      <div className="mt-1.5 space-y-0.5 font-mono-tabular text-[#172B21]">
        <div className="text-[#2B5B84]">
          {d.is_past ? 'Observed Hourly Rain' : 'Forecast Hourly Rain'}: {d.rain_mm.toFixed(2)} mm/hr
        </div>
        <div>
          Temp: {d.temp_c.toFixed(1)} °C · RH: {d.humidity}%
        </div>
        <div className="text-[#455049]">
          Wind: {d.wind.toFixed(1)} km/h · {d.weather_label}
        </div>
      </div>
    </div>
  );
}

function DailyRainfallTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: DailyChartDatum }[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const d = payload[0].payload;
  const horizonLabel = d.is_past
    ? 'Past Observation (Open-Meteo recent archive)'
    : d.is_today
      ? 'Forecast Horizon · Today (Open-Meteo)'
      : 'Forecast Horizon (Open-Meteo)';

  return (
    <div className="rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-[#172B21] font-mono-tabular">
        {d.full_date} (00:00–23:59 IST)
      </div>
      <div
        className={`mt-0.5 text-[11px] font-medium ${
          d.is_past ? 'text-[#5C6760]' : 'text-[#2E5E46]'
        }`}
      >
        {horizonLabel}
      </div>
      <div className="mt-1.5 space-y-0.5 font-mono-tabular text-[#172B21]">
        <div>
          {d.is_past ? 'Observed Daily Rain' : 'Forecast Daily Rain'}: {d.daily_mm.toFixed(2)} mm
        </div>
        <div className="text-[#B36B20]">72h Rolling Total: {d.rolling_72h_mm.toFixed(2)} mm</div>
        <div className="text-[#455049]">Window Cumulative: {d.cumulative_mm.toFixed(2)} mm</div>
      </div>
    </div>
  );
}

function HistoricalBaselineTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: { payload?: MonthlyBaselineDatum }[];
}) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const d = payload[0].payload;
  return (
    <div className="rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-xs shadow-sm">
      <div className="font-semibold text-[#172B21]">{d.month_label} (2023–2026)</div>
      <div className="mt-1 space-y-0.5 font-mono-tabular">
        <div className="text-[#496B59]">
          IMD Mean Daily Rain:{' '}
          {d.imd_mean_daily_mm !== null ? `${d.imd_mean_daily_mm.toFixed(2)} mm/day` : 'No IMD data (Jun–Oct)'}
        </div>
        <div className="text-[#BD4B28]">
          Documented Landslide Events: {d.event_count} {d.event_count === 1 ? 'event' : 'events'}
        </div>
      </div>
    </div>
  );
}

export function WeatherSection() {
  const [data, setData] = useState<WeatherPayload | null>(null);
  const [selectedNode, setSelectedNode] = useState('CORR_MID_GALOGI');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadWeather = async (refresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiGet<WeatherPayload>(
        `/api/weather${refresh ? '?refresh=true' : ''}`
      );
      setData(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to fetch weather intelligence');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadWeather(false);
  }, []);

  if (loading && !data) {
    return <div className="h-96 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-sm text-[#7D2020]">
        Unable to load weather intelligence: {error}
      </div>
    );
  }

  const f = data.forecast;
  const nodeKeys = Object.keys(f.nodes);
  const activeNode = f.nodes[selectedNode] || (nodeKeys.length > 0 ? f.nodes[nodeKeys[0]] : null);

  // Explicit Asia/Kolkata clock for current-hour lookup & forward 24h / 72h sums
  const istClock = getIstClockContext();
  const activeHourly = activeNode?.hourly ?? [];

  // Build cumulative rainfall curve over the forecast window
  let cumSum = 0;
  const cumulativeDaily: DailyChartDatum[] =
    activeNode?.daily.map((d) => {
      cumSum = Number((cumSum + d.precipitation_sum_mm).toFixed(2));
      return {
        date: d.date.slice(5),
        full_date: d.date,
        is_today: d.date === istClock.dateStr,
        daily_mm: d.precipitation_sum_mm,
        cumulative_mm: cumSum,
        rolling_72h_mm: d.rain_72h_rolling_mm,
        is_past: d.is_past_observation_window,
      };
    }) || [];

  const currentHourObs = selectCurrentIstHourObservation(activeHourly, istClock);
  const rain24Summary = computeForwardRainfallWindow(activeHourly, istClock.hourKey, 24);
  const rain72Summary = computeForwardRainfallWindow(activeHourly, istClock.hourKey, 72);

  const upcomingHourly: HourlyChartDatum[] = getForwardHourlySeries(
    activeHourly,
    istClock.hourKey,
    72
  ).map((h) => ({
    time: `${h.time.slice(5, 10)} ${h.time.slice(11, 16)}`,
    full_time: `${h.time.slice(0, 10)} ${h.time.slice(11, 16)} IST`,
    rain_mm: h.precipitation_mm,
    temp_c: h.temperature_c,
    humidity: h.relative_humidity_pct,
    wind: h.wind_speed_kmh,
    weather_label: h.weather_label,
    is_past: h.time < istClock.hourKey,
    is_current_hour: h.time === istClock.hourKey,
  }));

  const eventPoints = data.historical_event_vs_control_windows.filter(
    (w) => w.record_type === 'landslide_or_disruption_event'
  );
  const controlPoints = data.historical_event_vs_control_windows.filter(
    (w) => w.record_type !== 'landslide_or_disruption_event'
  );

  const baselineMeanDaily = data.current_month_baseline?.imd_mean_daily_mm ?? null;
  const todayForecastDaily =
    activeNode?.daily.find((d) => d.date === istClock.dateStr)?.precipitation_sum_mm ?? null;

  const formattedRetrievedUtc = `${f.retrieved_at_utc.slice(0, 19).replace('T', ' ')} UTC`;

  return (
    <div className="space-y-6">
      {/* Header + Node Selector */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C6760]">
            <span>Source: {f.source}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {f.status === 'degraded'
                ? `Last successful retrieval: ${formattedRetrievedUtc}`
                : f.status === 'unavailable'
                  ? `Last attempt: ${formattedRetrievedUtc}`
                  : `Retrieved: ${formattedRetrievedUtc}`}
            </span>
          </div>
          <h2 className="text-lg font-semibold text-[#172B21] mt-0.5">
            Corridor Weather Intelligence &amp; Rainfall Anomaly Analysis
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {nodeKeys.length > 0 && (
            <select
              value={selectedNode}
              onChange={(e) => setSelectedNode(e.target.value)}
              className="rounded-md border border-[#D2D7D3] bg-white px-3 py-1.5 text-xs text-[#172B21]"
            >
              {nodeKeys.map((k) => (
                <option key={k} value={k}>
                  {f.nodes[k].label} ({f.nodes[k].elevation_label})
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => loadWeather(true)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D2D7D3] bg-white px-3 py-1.5 text-xs font-medium text-[#172B21] hover:bg-[#F7F8F6] whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Forecast</span>
          </button>
        </div>
      </div>

      {f.status === 'degraded' && (
        <div
          role="alert"
          className="rounded-lg border border-[#E6C69C] bg-[#FCF2E6] p-4 text-xs text-[#8C5012] flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#B36B20]" />
          <div>
            <div className="font-semibold">
              Stale Cache Active — Showing Previously Cached Open-Meteo Forecast
            </div>
            <div className="mt-0.5">
              The latest Open-Meteo refresh request failed ({f.error_message || 'upstream error'}).
              Cached corridor forecast data is shown below. Last successful retrieval:{' '}
              <span className="font-mono-tabular font-medium">{formattedRetrievedUtc}</span>.
            </div>
          </div>
        </div>
      )}

      {f.status === 'unavailable' && (
        <div
          role="alert"
          className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-xs text-[#7D2020] flex items-start gap-2.5"
        >
          <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#BD4B28]" />
          <div>
            <div className="font-semibold">Live Open-Meteo Forecast Unavailable</div>
            <div className="mt-0.5">
              Open-Meteo live forecast could not be retrieved and no cached forecast is available (
              {f.error_message || 'upstream request failed'}). Historical baselines below remain
              genuine repository records and are never substituted as live forecasts.
            </div>
          </div>
        </div>
      )}

      {/* Live Forecast KPIs */}
      {activeNode && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
            <div className="text-xs text-[#5C6760]">Next 24h Rainfall Total</div>
            <div className="mt-1 text-xl font-semibold font-mono-tabular text-[#172B21]">
              {rain24Summary.status === 'unavailable' || rain24Summary.totalMm === null ? (
                <span className="text-base text-[#7D2020]">Unavailable</span>
              ) : (
                <>
                  {rain24Summary.totalMm.toFixed(1)} mm
                  {rain24Summary.status === 'partial' && (
                    <span className="ml-1.5 text-xs font-medium text-[#8C5012]">
                      (Partial)
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5C6760]">
              {rain24Summary.status === 'complete'
                ? `Next 24h from ${istClock.hourLabel} (24/24 hrs)`
                : rain24Summary.status === 'partial'
                  ? `Partial: ${rain24Summary.observedHours}/24 hrs from ${istClock.hourLabel}`
                  : `No forward hourly coverage from ${istClock.hourLabel}`}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
            <div className="text-xs text-[#5C6760]">Next 72h Accumulation</div>
            <div className="mt-1 text-xl font-semibold font-mono-tabular text-[#172B21]">
              {rain72Summary.status === 'unavailable' || rain72Summary.totalMm === null ? (
                <span className="text-base text-[#7D2020]">Unavailable</span>
              ) : (
                <>
                  {rain72Summary.totalMm.toFixed(1)} mm
                  {rain72Summary.status === 'partial' && (
                    <span className="ml-1.5 text-xs font-medium text-[#8C5012]">
                      (Partial)
                    </span>
                  )}
                </>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5C6760]">
              {rain72Summary.status === 'complete'
                ? `From ${istClock.hourLabel} · Event median: 42.4 mm (IFS)`
                : rain72Summary.status === 'partial'
                  ? `Partial: ${rain72Summary.observedHours}/72 hrs from ${istClock.hourLabel}`
                  : `No forward hourly coverage from ${istClock.hourLabel}`}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
            <div className="text-xs text-[#5C6760]">Current Hour Temp / RH</div>
            <div className="mt-1 text-xl font-semibold font-mono-tabular text-[#172B21]">
              {currentHourObs.status === 'available' && currentHourObs.point ? (
                <>
                  {currentHourObs.point.temperature_c}°C · {currentHourObs.point.relative_humidity_pct}%
                </>
              ) : (
                <span className="text-base text-[#7D2020]">Unavailable</span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5C6760]">
              {currentHourObs.status === 'available' && currentHourObs.point
                ? `${currentHourObs.hourLabel} · Wind: ${currentHourObs.point.wind_speed_kmh} km/h`
                : `No hourly record for ${currentHourObs.hourLabel}`}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
            <div className="text-xs text-[#5C6760]">Baseline Anomaly</div>
            <div className="mt-1 text-xl font-semibold font-mono-tabular text-[#172B21]">
              {baselineMeanDaily === null
                ? 'No baseline'
                : todayForecastDaily !== null
                  ? `${todayForecastDaily - baselineMeanDaily >= 0 ? '+' : ''}${(
                      todayForecastDaily - baselineMeanDaily
                    ).toFixed(1)} mm`
                  : 'Unavailable'}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5C6760]">
              {baselineMeanDaily !== null
                ? `vs IMD daily mean (${baselineMeanDaily} mm)`
                : 'IMD baseline covers Jun–Oct monsoon'}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
            <div className="text-xs text-[#5C6760]">Forecast Horizon</div>
            <div className="mt-1 text-sm font-semibold font-mono-tabular text-[#172B21]">
              {f.forecast_horizon_start} → {f.forecast_horizon_end}
            </div>
            <div className="mt-0.5 text-[11px] text-[#5C6760]">Timezone: {f.timezone}</div>
          </div>
        </div>
      )}

      {/* Hourly + Daily + Cumulative Charts */}
      {activeNode && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Hourly Rainfall Forecast (Next 72 Hours, mm/hr)
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5 mb-3">
              Forward 72-hour series from {istClock.hourLabel} at {activeNode.label} ({activeNode.latitude}°N, {activeNode.longitude}°E)
            </p>
            {upcomingHourly.length === 0 ? (
              <div className="h-60 flex items-center justify-center rounded border border-dashed border-[#D2D7D3] text-xs text-[#5C6760]">
                Forward hourly forecast series unavailable from {istClock.hourLabel}.
              </div>
            ) : (
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={upcomingHourly}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                    <XAxis dataKey="time" tick={{ fontSize: 10, fill: '#5C6760' }} minTickGap={24} />
                    <YAxis tick={{ fontSize: 11, fill: '#5C6760' }} />
                    <Tooltip content={<HourlyRainfallTooltip />} />
                    <Line type="monotone" dataKey="rain_mm" name="Hourly Rain (mm/hr)" stroke="#2B5B84" strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Daily Precipitation, Rolling 72h &amp; Cumulative Total (mm)
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5 mb-2">
              Past 3-day observation window distinguished from 14-day Open-Meteo forecast horizon
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#5C6760] mb-3">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#95A19A]" />
                <span>Past Observation (3d)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#496B59]" />
                <span>Forecast Horizon (14d)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 bg-[#B36B20]" />
                <span>72h Rolling</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-0.5 w-3 border-t border-dashed border-[#172B21]" />
                <span>Cumulative</span>
              </span>
            </div>
            <div className="h-60">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={cumulativeDaily}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#5C6760' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#5C6760' }} />
                  <Tooltip content={<DailyRainfallTooltip />} />
                  <Bar dataKey="daily_mm" name="Daily Rain (mm)" radius={[2, 2, 0, 0]}>
                    {cumulativeDaily.map((entry) => (
                      <Cell
                        key={entry.full_date}
                        fill={entry.is_past ? '#95A19A' : '#496B59'}
                      />
                    ))}
                  </Bar>
                  <Line type="monotone" dataKey="rolling_72h_mm" name="72h Rolling (mm)" stroke="#B36B20" strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="cumulative_mm" name="Cumulative (mm)" stroke="#172B21" strokeWidth={1.5} strokeDasharray="4 4" dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* Historical Baseline + Rainfall vs Landslide Correlation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#172B21]">
            Historical Monsoon Baseline (IMD WMO 42111 · {data.imd_daily_monsoon_count} obs)
          </h3>
          <p className="text-xs text-[#5C6760] mt-0.5 mb-3">
            Mean daily monsoon rainfall vs. documented landslide event count by month (2023–2026)
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={data.monthly_historical_baseline}
                margin={{ top: 8, right: 8, bottom: 0, left: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis dataKey="month_label" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis
                  yAxisId="rain"
                  orientation="left"
                  width={48}
                  tick={{ fontSize: 11, fill: '#496B59' }}
                  label={{
                    value: 'Mean Daily Rain (mm)',
                    angle: -90,
                    position: 'insideLeft',
                    offset: 10,
                    style: { fontSize: 10, fill: '#496B59', textAnchor: 'middle' },
                  }}
                />
                <YAxis
                  yAxisId="events"
                  orientation="right"
                  width={46}
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: '#BD4B28' }}
                  label={{
                    value: 'Landslide Events',
                    angle: 90,
                    position: 'insideRight',
                    offset: 10,
                    style: { fontSize: 10, fill: '#BD4B28', textAnchor: 'middle' },
                  }}
                />
                <Tooltip content={<HistoricalBaselineTooltip />} />
                <Area
                  yAxisId="rain"
                  type="monotone"
                  dataKey="imd_mean_daily_mm"
                  name="IMD Mean Daily Rain (mm)"
                  stroke="#496B59"
                  fill="#496B59"
                  fillOpacity={0.18}
                />
                <Area
                  yAxisId="events"
                  type="monotone"
                  dataKey="event_count"
                  name="Documented Landslide Events (count)"
                  stroke="#BD4B28"
                  fill="#BD4B28"
                  fillOpacity={0.12}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#172B21]">
            Historical Rainfall vs. Documented Landslide Events (ECMWF IFS 9 km)
          </h3>
          <p className="text-xs text-[#5C6760] mt-0.5 mb-3">
            24h vs. 72h antecedent rainfall across 34 landslide events (rust) and 24 non-event controls (sage)
          </p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 8, right: 16, bottom: 8, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis type="number" dataKey="rain_24h_mm" name="24h Rain" unit=" mm" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis type="number" dataKey="rain_72h_mm" name="72h Rain" unit=" mm" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <Tooltip />
                <Scatter name="Landslide / Disruption Event (n=34)" data={eventPoints} fill="#BD4B28" />
                <Scatter name="Non-Event Control Day (n=24)" data={controlPoints} fill="#496B59" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
