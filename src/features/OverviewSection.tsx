import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { apiGet } from '../lib/api';

interface OverviewData {
  disclaimer: string;
  summary: {
    total_landslide_events: number;
    total_road_closures: number;
    total_road_segments: number;
    available_routes_count: number;
    verified_alternate_routes_count: number;
    most_affected_segment: {
      road_segment_id: string;
      segment_name: string;
      landslides: number;
      closures: number;
    } | null;
    date_span: string;
    control_dates_count: number;
    hourly_observations_count: number;
  };
  year_trend: { year: number; landslides: number; closures: number }[];
  month_trend: { month: number; label: string; landslides: number; closures: number }[];
  segment_ranking: {
    road_segment_id: string;
    segment_name: string;
    length_km: number;
    landslides: number;
    closures: number;
    baseline_static_score: number;
  }[];
  incident_distribution: { category: string; count: number }[];
  historical_rainfall_trend: {
    year: number;
    total_mm: number;
    max_daily_mm: number;
    obs_days: number;
  }[];
}

interface OverviewSectionProps {
  onNavigate: (tab: string) => void;
}

export function OverviewSection({ onNavigate }: OverviewSectionProps) {
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<OverviewData>('/api/overview')
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load overview'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-sm text-[#7D2020]">
        Unable to load repository overview: {error || 'Unknown error'}
      </div>
    );
  }

  const s = data.summary;

  return (
    <div className="space-y-6">
      {/* Header strip */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 rounded-lg border border-[#E2E6E1] bg-white p-5">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs text-[#5C6760]">
            <span>Study Corridor: Dehradun–Mussoorie (SH-01 & Alternate Detours)</span>
            <span aria-hidden="true">·</span>
            <span>Uttarakhand, India</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{s.date_span}</span>
          </div>
          <h2 className="text-xl font-semibold text-[#172B21]">
            Corridor Hazard &amp; Historical Evidence Overview
          </h2>
          <p className="text-sm text-[#5C6760] leading-relaxed">
            All metrics below are computed directly from the curated repository datasets (
            <span className="font-mono-tabular">{s.total_landslide_events}</span> documented incidents,{' '}
            <span className="font-mono-tabular">{s.total_road_closures}</span> closures,{' '}
            <span className="font-mono-tabular">{s.control_dates_count}</span> non-event controls, and{' '}
            <span className="font-mono-tabular">{s.hourly_observations_count.toLocaleString()}</span> weather records).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            onClick={() => onNavigate('planner')}
            className="inline-flex items-center gap-2 rounded-md bg-[#496B59] px-4 py-2 text-sm font-medium text-white hover:bg-[#3B5748] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Plan Your Journey</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            onClick={() => onNavigate('map')}
            className="inline-flex items-center gap-2 rounded-md border border-[#D2D7D3] bg-white px-4 py-2 text-sm font-medium text-[#172B21] hover:bg-[#F7F8F6] transition-colors whitespace-nowrap shrink-0"
          >
            <span>Open Risk Map</span>
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
          <div className="text-xs text-[#5C6760]">Documented Landslide Events</div>
          <div className="mt-1 text-2xl font-semibold font-mono-tabular text-[#172B21]">
            {s.total_landslide_events}
          </div>
          <div className="mt-1 text-xs text-[#5C6760]">Verified 2023–2026 records</div>
        </div>
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
          <div className="text-xs text-[#5C6760]">Documented Road Closures</div>
          <div className="mt-1 text-2xl font-semibold font-mono-tabular text-[#172B21]">
            {s.total_road_closures}
          </div>
          <div className="mt-1 text-xs text-[#5C6760]">Full, partial &amp; one-way events</div>
        </div>
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
          <div className="text-xs text-[#5C6760]">Mapped Road Segments</div>
          <div className="mt-1 text-2xl font-semibold font-mono-tabular text-[#172B21]">
            {s.total_road_segments}
          </div>
          <div className="mt-1 text-xs text-[#5C6760]">8 SH-01 · 4 alternate links</div>
        </div>
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
          <div className="text-xs text-[#5C6760]">Route Geometries</div>
          <div className="mt-1 text-2xl font-semibold font-mono-tabular text-[#172B21]">
            {s.available_routes_count}
          </div>
          <div className="mt-1 text-xs text-[#5C6760]">
            {s.verified_alternate_routes_count} verified alternates + 1 candidate
          </div>
        </div>
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-4">
          <div className="text-xs text-[#5C6760]">Most Affected Segment</div>
          <div className="mt-1 text-lg font-semibold font-mono-tabular text-[#94371B] truncate">
            {s.most_affected_segment?.road_segment_id ?? 'N/A'}
          </div>
          <div className="mt-1 text-xs text-[#5C6760] truncate">
            {s.most_affected_segment
              ? `${s.most_affected_segment.landslides} events · Galogi–Kolukhet`
              : ''}
          </div>
        </div>
      </div>

      {/* Charts Row 1 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Year-wise Documented Landslides &amp; Road Closures
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Annual count of verified corridor disruption records (2023–2026)
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.year_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis dataKey="year" tick={{ fontSize: 12, fill: '#5C6760' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5C6760' }} />
                <Tooltip />
                <Bar dataKey="landslides" name="Landslide / Disruption Events" fill="#496B59" radius={[3, 3, 0, 0]} />
                <Bar dataKey="closures" name="Road Closures" fill="#B36B20" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Month-wise Incident Seasonality Distribution
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Concentration across the June–October southwest monsoon window
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.month_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#5C6760' }} />
                <Tooltip />
                <Bar dataKey="landslides" name="Documented Events" fill="#BD4B28" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 rounded-lg border border-[#E2E6E1] bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Road Segment Incident Ranking
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Documented events &amp; closures per corridor segment (SEG-SH01-04 accounts for 58.8% of SH-01 events)
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={data.segment_ranking}
                layout="vertical"
                margin={{ left: 16, right: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis
                  type="category"
                  dataKey="road_segment_id"
                  width={130}
                  tick={{ fontSize: 11, fill: '#172B21' }}
                />
                <Tooltip />
                <Bar dataKey="landslides" name="Events" fill="#496B59" radius={[0, 3, 3, 0]} />
                <Bar dataKey="closures" name="Closures" fill="#A18427" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <div className="mb-4">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Historical Monsoon Rainfall (IMD 42111)
            </h3>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Dehradun station monsoon total (mm) &amp; single-day peak (mm)
            </p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data.historical_rainfall_trend}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis dataKey="year" tick={{ fontSize: 12, fill: '#5C6760' }} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <Tooltip />
                <Bar yAxisId="left" dataKey="total_mm" name="Monsoon Sum (mm)" fill="#6C8C7B" radius={[3, 3, 0, 0]} />
                <Line yAxisId="right" type="monotone" dataKey="max_daily_mm" name="Peak Day (mm)" stroke="#9B2C2C" strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Incident Type Distribution Table + Chart */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
        <div className="mb-3">
          <h3 className="text-sm font-semibold text-[#172B21]">
            Documented Incident Distribution by Hazard Mechanism
          </h3>
          <p className="text-xs text-[#5C6760] mt-0.5">
            Normalized categories derived from reported event types across all 34 corridor records
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#E2E6E1] text-xs text-[#5C6760]">
                <th className="py-2 pr-4 font-medium">Hazard Category</th>
                <th className="py-2 px-4 font-medium text-right">Events</th>
                <th className="py-2 pl-4 font-medium text-right">Share</th>
                <th className="py-2 pl-6 font-medium w-1/2">Distribution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1ED]">
              {data.incident_distribution.map((row) => {
                const pct = Math.round((row.count / s.total_landslide_events) * 100);
                return (
                  <tr key={row.category} className="hover:bg-[#F7F8F6]">
                    <td className="py-2.5 pr-4 text-[#172B21] font-medium">{row.category}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{row.count}</td>
                    <td className="py-2.5 pl-4 text-right font-mono-tabular text-[#5C6760]">
                      {pct}%
                    </td>
                    <td className="py-2.5 pl-6">
                      <div className="h-2 w-full rounded bg-[#EEF1ED]">
                        <div
                          className="h-2 rounded bg-[#496B59]"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
