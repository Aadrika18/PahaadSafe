import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Play, Pause, SkipBack, SkipForward } from 'lucide-react';
import { apiGet } from '../lib/api';
import { CorridorMap } from '../components/CorridorMap';
import type {
  AlternativeRoute,
  LandslideEvent,
  RoadClosure,
  RoadSegment,
} from '../types/pahaadsafe';

interface HistoricalPayload {
  events: LandslideEvent[];
  closures: RoadClosure[];
  seasonality_matrix: Record<string, number | string>[];
  duration_buckets: { bucket: string; count: number }[];
  available_years: number[];
  available_categories: string[];
  segments: RoadSegment[];
  limitation_note: string;
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function HistoricalSection() {
  const [year, setYear] = useState<string>('ALL');
  const [month, setMonth] = useState<string>('ALL');
  const [segment, setSegment] = useState<string>('ALL');
  const [category, setCategory] = useState<string>('ALL');

  const [data, setData] = useState<HistoricalPayload | null>(null);
  const [routes, setRoutes] = useState<AlternativeRoute[]>([]);
  const [replayIdx, setReplayIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistorical = async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (year !== 'ALL') params.set('year', year);
    if (month !== 'ALL') params.set('month', month);
    if (segment !== 'ALL') params.set('segment', segment);
    if (category !== 'ALL') params.set('category', category);

    try {
      const [histRes, rtRes] = await Promise.all([
        apiGet<HistoricalPayload>(`/api/historical?${params.toString()}`),
        routes.length === 0
          ? apiGet<{ routes: AlternativeRoute[] }>('/api/routes')
          : Promise.resolve({ routes }),
      ]);
      setData(histRes);
      if (routes.length === 0) setRoutes(rtRes.routes);
      setReplayIdx(0);
      setPlaying(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load historical analytics');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchHistorical();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month, segment, category]);

  useEffect(() => {
    if (!playing || !data || data.events.length === 0) return;
    const id = setInterval(() => {
      setReplayIdx((prev) => {
        if (prev + 1 >= data.events.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1100);
    return () => clearInterval(id);
  }, [playing, data]);

  const activeReplayEvent = data?.events[replayIdx] || null;
  const replayVisibleEvents =
    data && playing ? data.events.slice(0, replayIdx + 1) : data?.events || [];

  return (
    <div className="space-y-6">
      {/* Filters Header */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-[#172B21]">
            Historical Corridor Incident Analytics &amp; Chronological Replay
          </h2>
          <p className="text-xs text-[#5C6760] mt-0.5">
            {data?.limitation_note ||
              'Explore verified 2023–2026 landslide and closure records across SH-01.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-[#5C6760] mb-1">Year</label>
            <select
              value={year}
              onChange={(e) => setYear(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Years (2023–2026)</option>
              {(data?.available_years || [2023, 2024, 2025, 2026]).map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#5C6760] mb-1">Month</label>
            <select
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Months</option>
              {MONTH_LABELS.map((m, idx) => (
                <option key={m} value={String(idx + 1)}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#5C6760] mb-1">
              Road Segment
            </label>
            <select
              value={segment}
              onChange={(e) => setSegment(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Segments</option>
              {(data?.segments || []).map((s) => (
                <option key={s.road_segment_id} value={s.road_segment_id}>
                  {s.road_segment_id}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium text-[#5C6760] mb-1">
              Hazard Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-2.5 py-1.5 text-xs"
            >
              <option value="ALL">All Incident Types</option>
              {(data?.available_categories || []).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-xs text-[#7D2020]">
          {error}
        </div>
      )}

      {loading || !data ? (
        <div className="h-80 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />
      ) : (
        <>
          {/* Chronological Replay + Hotspot Map */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[#172B21]">
                  Historical Hotspot Map ({replayVisibleEvents.length} of {data.events.length} events shown)
                </h3>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setReplayIdx((i) => Math.max(0, i - 1))}
                    disabled={data.events.length === 0 || replayIdx === 0}
                    className="rounded border border-[#D2D7D3] p-1.5 text-[#172B21] hover:bg-[#F7F8F6] disabled:opacity-40"
                    title="Previous event"
                  >
                    <SkipBack className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (replayIdx >= data.events.length - 1) setReplayIdx(0);
                      setPlaying((p) => !p);
                    }}
                    disabled={data.events.length === 0}
                    className="inline-flex items-center gap-1 rounded bg-[#496B59] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#3B5748] disabled:opacity-40"
                  >
                    {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    <span>{playing ? 'Pause Replay' : 'Replay Chronology'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setReplayIdx((i) => Math.min(data.events.length - 1, i + 1))}
                    disabled={data.events.length === 0 || replayIdx >= data.events.length - 1}
                    className="rounded border border-[#D2D7D3] p-1.5 text-[#172B21] hover:bg-[#F7F8F6] disabled:opacity-40"
                    title="Next event"
                  >
                    <SkipForward className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <CorridorMap
                segments={data.segments}
                routes={routes}
                events={replayVisibleEvents}
                closures={data.closures}
                layers={{
                  mainCorridor: true,
                  altRoutes: false,
                  landslides: true,
                  closures: false,
                  segmentBoundaries: true,
                  rainfallNodes: false,
                }}
                selectedSegmentId={activeReplayEvent?.road_segment_id || null}
                heightClass="h-80"
              />

              {data.events.length > 0 && (
                <div className="pt-1">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, data.events.length - 1)}
                    value={replayIdx}
                    onChange={(e) => {
                      setPlaying(false);
                      setReplayIdx(Number(e.target.value));
                    }}
                    className="w-full accent-[#496B59]"
                  />
                </div>
              )}
            </div>

            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
              <div className="text-xs text-[#5C6760] font-mono-tabular">
                Chronological Inspector · {data.events.length > 0 ? `${replayIdx + 1} / ${data.events.length}` : '0 / 0'}
              </div>
              {activeReplayEvent ? (
                <div className="space-y-2.5 text-xs">
                  <div className="font-semibold text-sm text-[#172B21]">
                    {activeReplayEvent.event_id} · {activeReplayEvent.event_date}
                  </div>
                  <div className="text-[#5C6760]">{activeReplayEvent.location}</div>
                  <dl className="grid grid-cols-2 gap-2 pt-2 border-t border-[#EEF1ED]">
                    <div>
                      <dt className="text-[#5C6760]">Segment</dt>
                      <dd className="font-mono-tabular font-semibold text-[#172B21]">
                        {activeReplayEvent.road_segment_id}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6760]">Closure Type</dt>
                      <dd className="font-mono-tabular text-[#172B21]">
                        {activeReplayEvent.closure_type}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6760]">24h / 72h IFS Rain</dt>
                      <dd className="font-mono-tabular text-[#172B21]">
                        {activeReplayEvent.rain_24h_mm ?? 'N/A'} / {activeReplayEvent.rain_72h_mm ?? 'N/A'} mm
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#5C6760]">Confirmed Duration</dt>
                      <dd className="font-mono-tabular text-[#172B21]">
                        {activeReplayEvent.confirmed_duration_hours !== null
                          ? `${activeReplayEvent.confirmed_duration_hours} hrs`
                          : 'Unverified'}
                      </dd>
                    </div>
                  </dl>
                  <div className="pt-2 border-t border-[#EEF1ED] text-[#415249]">
                    <strong>Type:</strong> {activeReplayEvent.event_type}
                  </div>
                  <div className="text-[#5C6760] leading-relaxed">
                    {activeReplayEvent.severity}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#5C6760]">
                  No documented events match the active filters.
                </div>
              )}
            </div>
          </div>

          {/* Seasonality Heatmap Matrix + Duration + Rainfall Scatter */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Month-wise Seasonality Heatmap
              </h3>
              <p className="text-xs text-[#5C6760] mb-3">
                Filtered event counts per year &amp; calendar month
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-center text-[11px] font-mono-tabular">
                  <thead>
                    <tr className="text-[#5C6760]">
                      <th className="py-1 text-left">Year</th>
                      {MONTH_LABELS.slice(5, 10).map((m) => (
                        <th key={m} className="py-1 px-1">
                          {m}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.seasonality_matrix.map((row) => (
                      <tr key={String(row.year)}>
                        <td className="py-1.5 text-left font-semibold text-[#172B21]">
                          {row.year}
                        </td>
                        {[6, 7, 8, 9, 10].map((m) => {
                          const v = Number(row[`m${m}`] || 0);
                          const bg =
                            v === 0
                              ? '#F7F8F6'
                              : v <= 2
                                ? '#E5ECE7'
                                : v <= 4
                                  ? '#E8C9A2'
                                  : '#E8BEB0';
                          return (
                            <td key={m} className="p-0.5">
                              <div
                                className="rounded py-1.5 border border-[#E2E6E1] text-[#172B21]"
                                style={{ backgroundColor: bg }}
                              >
                                {v}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Closure Duration Distribution
              </h3>
              <p className="text-xs text-[#5C6760] mb-3">
                Closures lacking verified clock times are tracked explicitly as unverified
              </p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.duration_buckets}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                    <XAxis dataKey="bucket" tick={{ fontSize: 10, fill: '#5C6760' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#5C6760' }} />
                    <Tooltip />
                    <Bar dataKey="count" name="Closures" fill="#A18427" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Event Rainfall Scatter (24h vs. 72h mm)
              </h3>
              <p className="text-xs text-[#5C6760] mb-3">
                ECMWF IFS 9 km precipitation preceding each filtered event
              </p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                    <XAxis type="number" dataKey="rain_24h_mm" name="24h Rain" unit=" mm" tick={{ fontSize: 10, fill: '#5C6760' }} />
                    <YAxis type="number" dataKey="rain_72h_mm" name="72h Rain" unit=" mm" tick={{ fontSize: 10, fill: '#5C6760' }} />
                    <Tooltip />
                    <Scatter
                      data={data.events.filter((e) => e.rain_24h_mm !== null)}
                      fill="#BD4B28"
                      name="Documented Event"
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Documented Event Timeline Table */}
          <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
            <h3 className="text-sm font-semibold text-[#172B21] mb-3">
              Documented Event Timeline ({data.events.length} records)
            </h3>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-white border-b border-[#E2E6E1] text-[#5C6760]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 px-3 font-medium">Segment</th>
                    <th className="py-2 px-3 font-medium">Location</th>
                    <th className="py-2 px-3 font-medium">Hazard Category</th>
                    <th className="py-2 px-3 font-medium text-right">24h / 72h Rain</th>
                    <th className="py-2 pl-3 font-medium text-right">Duration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF1ED]">
                  {data.events.map((ev, idx) => (
                    <tr
                      key={ev.event_id}
                      onClick={() => setReplayIdx(idx)}
                      className={`cursor-pointer ${
                        idx === replayIdx ? 'bg-[#F2F5F2]' : 'hover:bg-[#F7F8F6]'
                      }`}
                    >
                      <td className="py-2 pr-3 font-mono-tabular whitespace-nowrap text-[#172B21]">
                        {ev.event_date}
                      </td>
                      <td className="py-2 px-3 font-mono-tabular whitespace-nowrap">
                        {ev.road_segment_id}
                      </td>
                      <td className="py-2 px-3 max-w-xs truncate">{ev.location}</td>
                      <td className="py-2 px-3">{ev.event_category}</td>
                      <td className="py-2 px-3 text-right font-mono-tabular whitespace-nowrap">
                        {ev.rain_24h_mm ?? 'N/A'} / {ev.rain_72h_mm ?? 'N/A'} mm
                      </td>
                      <td className="py-2 pl-3 text-right font-mono-tabular whitespace-nowrap">
                        {ev.confirmed_duration_hours !== null
                          ? `${ev.confirmed_duration_hours} h`
                          : 'Unverified'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
