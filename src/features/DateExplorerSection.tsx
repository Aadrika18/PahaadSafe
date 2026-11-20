import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiGet } from '../lib/api';
import { formatMm, getRiskStyle } from '../lib/riskStyles';
import { RiskLabel } from '../components/RiskLabel';
import type { CalendarDayAssessment, RiskLevel } from '../types/pahaadsafe';

interface ExplorerResponse {
  weather_status: string;
  retrieved_at_utc: string;
  horizon_start: string | null;
  horizon_end: string | null;
  days: CalendarDayAssessment[];
  best_windows: {
    date: string;
    window_label: string;
    avg_rain_mm_hr: number;
    daily_risk_level: RiskLevel;
    daily_score: number | null;
    note: string;
  }[];
}

export function DateExplorerSection() {
  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const defaultEnd = new Date(Date.now() + 17 * 86400_000).toISOString().slice(0, 10);

  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [prefStartHour, setPrefStartHour] = useState(6);
  const [prefEndHour, setPrefEndHour] = useState(18);

  const [data, setData] = useState<ExplorerResponse | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadExplorer = async () => {
    setError(null);
    if (startDate > endDate) {
      setError('Start date must be on or before end date.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiGet<ExplorerResponse>(
        `/api/explorer/calendar?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}&preferredStartHour=${prefStartHour}&preferredEndHour=${prefEndHour}`
      );
      setData(res);
      if (res.days.length > 0 && !res.days.some((d) => d.date === selectedDate)) {
        const firstFuture = res.days.find((d) => d.in_forecast_horizon) || res.days[0];
        setSelectedDate(firstFuture.date);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load calendar explorer');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExplorer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeDay =
    data?.days.find((d) => d.date === selectedDate) || data?.days[0] || null;

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#172B21]">
              Date-wise Travel Safety Explorer &amp; Window Finder
            </h2>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Compare available forecast dates along SH-01. Dates beyond the Open-Meteo 14-day horizon are marked Unknown rather than fabricated.
            </p>
          </div>
          {data?.horizon_end && (
            <div className="text-xs font-mono-tabular text-[#5C6760] shrink-0">
              Forecast Horizon: {data.horizon_start} → {data.horizon_end}
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadExplorer();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] px-3 py-1.5 text-sm font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              End Date (max 31 days)
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] px-3 py-1.5 text-sm font-mono-tabular"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Preferred Earliest Hour
            </label>
            <select
              value={prefStartHour}
              onChange={(e) => setPrefStartHour(Number(e.target.value))}
              className="w-full rounded-md border border-[#D2D7D3] px-3 py-1.5 text-sm font-mono-tabular bg-white"
            >
              {Array.from({ length: 22 }, (_, h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, '0')}:00 IST
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Preferred Latest Hour
            </label>
            <select
              value={prefEndHour}
              onChange={(e) => setPrefEndHour(Number(e.target.value))}
              className="w-full rounded-md border border-[#D2D7D3] px-3 py-1.5 text-sm font-mono-tabular bg-white"
            >
              {Array.from({ length: 23 - prefStartHour }, (_, idx) => {
                const h = prefStartHour + 1 + idx;
                return (
                  <option key={h} value={h}>
                    {String(h).padStart(2, '0')}:00 IST
                  </option>
                );
              })}
            </select>
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-md bg-[#496B59] px-4 py-2 text-sm font-medium text-white hover:bg-[#3B5748] disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            {loading ? 'Updating...' : 'Explore Dates'}
          </button>
        </form>

        {error && (
          <div className="rounded-md border border-[#E2B0B0] bg-[#FBEAEA] px-3 py-2 text-xs text-[#7D2020]">
            {error}
          </div>
        )}
      </div>

      {/* Calendar Heatmap Grid */}
      {data && (
        <>
          <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-[#172B21]">
                Calendar Risk Heatmap (Click any date for hourly &amp; segment breakdown)
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <RiskLabel level="Low" compact />
                <RiskLabel level="Moderate" compact />
                <RiskLabel level="Elevated" compact />
                <RiskLabel level="High" compact />
                <RiskLabel level="Very high" compact />
                <RiskLabel level="Unknown" compact />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-7 gap-2.5">
              {data.days.map((day) => {
                const st = getRiskStyle(day.risk_level);
                const isSelected = activeDay?.date === day.date;
                const dObj = new Date(`${day.date}T00:00:00Z`);
                const weekday = dObj.toLocaleDateString('en-US', {
                  weekday: 'short',
                  timeZone: 'UTC',
                });

                return (
                  <button
                    key={day.date}
                    type="button"
                    onClick={() => setSelectedDate(day.date)}
                    className={`text-left rounded-md border p-2.5 transition-all ${
                      isSelected ? 'ring-2 ring-[#172B21]' : 'hover:border-[#496B59]'
                    }`}
                    style={{
                      backgroundColor: st.bgHex,
                      borderColor: isSelected ? '#172B21' : st.borderHex,
                    }}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#5C6760]">
                      <span className="font-mono-tabular font-medium text-[#172B21]">
                        {day.date.slice(5)}
                      </span>
                      <span>{weekday}</span>
                    </div>
                    <div
                      className="mt-1.5 text-xs font-semibold"
                      style={{ color: st.textHex }}
                    >
                      {day.risk_level}
                    </div>
                    <div className="mt-0.5 text-[11px] font-mono-tabular text-[#5C6760]">
                      {day.in_forecast_horizon
                        ? `${day.score}/100 · ${day.rain_24h_mm ?? 0} mm`
                        : 'No forecast'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Date Deep Dive + Best Window Finder */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {activeDay && (
              <div className="lg:col-span-2 rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#EEF1ED]">
                  <div>
                    <div className="text-xs text-[#5C6760] font-mono-tabular">
                      Selected Date · {activeDay.date}
                    </div>
                    <h3 className="text-base font-semibold text-[#172B21]">
                      {activeDay.weather_label}
                    </h3>
                  </div>
                  <RiskLabel level={activeDay.risk_level} score={activeDay.score} />
                </div>

                {activeDay.in_forecast_horizon ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div>
                        <div className="text-[#5C6760]">24h Rainfall</div>
                        <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                          {formatMm(activeDay.rain_24h_mm)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5C6760]">72h Rolling Rain</div>
                        <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                          {formatMm(activeDay.rain_72h_mm)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5C6760]">Temp Range</div>
                        <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                          {activeDay.temp_min_c ?? 'N/A'}° – {activeDay.temp_max_c ?? 'N/A'}°C
                        </div>
                      </div>
                      <div>
                        <div className="text-[#5C6760]">Max Wind</div>
                        <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                          {activeDay.wind_max_kmh ?? 'N/A'} km/h
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="text-xs font-semibold text-[#172B21] mb-2">
                        Hourly Rainfall Forecast (mm/hr · Mid-Corridor Galogi Node)
                      </div>
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={activeDay.hourly.map((h) => ({
                              hour: h.time.slice(11, 16),
                              rain: h.precipitation_mm,
                            }))}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                            <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#5C6760' }} />
                            <YAxis tick={{ fontSize: 10, fill: '#5C6760' }} />
                            <Tooltip />
                            <Bar dataKey="rain" name="Precipitation (mm)" fill="#496B59" radius={[2, 2, 0, 0]} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#EEF1ED]">
                      <div>
                        <div className="text-xs font-semibold text-[#172B21] mb-1.5">
                          Major Contributing Factors
                        </div>
                        <ul className="space-y-1 text-xs text-[#5C6760] list-disc pl-4">
                          {activeDay.contributing_factors.map((f, idx) => (
                            <li key={idx}>{f}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-[#172B21] mb-1.5">
                          Segment-wise Snapshot
                        </div>
                        <div className="space-y-1 text-xs">
                          {activeDay.segment_risks.map((sr) => (
                            <div
                              key={sr.road_segment_id}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="font-mono-tabular text-[#172B21]">
                                {sr.road_segment_id}
                              </span>
                              <RiskLabel level={sr.risk_level} score={sr.score} />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-md border border-[#D0D5D1] bg-[#EFF1EE] p-4 text-xs text-[#4F5753] space-y-1.5">
                    <div className="font-semibold text-[#172B21]">
                      Forecast Unavailable Beyond Horizon
                    </div>
                    <p>
                      {activeDay.date} lies outside Open-Meteo&apos;s current 14-day forecast window ({data.horizon_start} to {data.horizon_end}). PahaadSafe does not fabricate future weather forecasts.
                    </p>
                    <p>
                      Static historical susceptibility baseline along SH-01 remains{' '}
                      <span className="font-mono-tabular font-semibold">
                        {activeDay.static_susceptibility_score}/100
                      </span>{' '}
                      based on 2023–2026 documented events.
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* Best Travel Window Finder */}
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#172B21]">
                  Best Travel Window Finder
                </h3>
                <p className="text-xs text-[#5C6760] mt-0.5">
                  Comparatively lower-risk departure windows within {String(prefStartHour).padStart(2, '0')}:00–{String(prefEndHour).padStart(2, '0')}:00 IST. Lower rainfall never guarantees road safety.
                </p>
              </div>

              {data.best_windows.length === 0 ? (
                <div className="text-xs text-[#5C6760] py-4">
                  No future dates with available forecast data in the selected range.
                </div>
              ) : (
                <div className="divide-y divide-[#EEF1ED]">
                  {data.best_windows.map((w, i) => (
                    <div key={`${w.date}-${i}`} className="py-2.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedDate(w.date)}
                          className="text-xs font-mono-tabular font-semibold text-[#496B59] hover:underline"
                        >
                          {w.date} · {w.window_label}
                        </button>
                        <RiskLabel level={w.daily_risk_level} score={w.daily_score} />
                      </div>
                      <div className="text-[11px] text-[#5C6760]">
                        Avg rain: <span className="font-mono-tabular">{w.avg_rain_mm_hr} mm/hr</span> · {w.note}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
