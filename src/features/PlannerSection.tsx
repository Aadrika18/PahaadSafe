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
import { Download, AlertTriangle } from 'lucide-react';
import { apiGet, apiPost } from '../lib/api';
import { downloadTravelAssessmentPdf } from '../lib/pdfReport';
import { formatMm, formatScore } from '../lib/riskStyles';
import { RiskLabel } from '../components/RiskLabel';
import type {
  CorridorLocation,
  PlanResponse,
  VehicleType,
} from '../types/pahaadsafe';

export function PlannerSection() {
  const [locations, setLocations] = useState<CorridorLocation[]>([]);
  const [originId, setOriginId] = useState('LOC-000-DDN');
  const [destinationId, setDestinationId] = useState('LOC-017');
  const [travelDate, setTravelDate] = useState(() =>
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  );
  const [departureTime, setDepartureTime] = useState('08:00');
  const [vehicleType, setVehicleType] = useState<VehicleType>('light_car');
  const [returnDate, setReturnDate] = useState('');

  const [result, setResult] = useState<PlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ locations: CorridorLocation[] }>('/api/corridor/locations')
      .then((d) => {
        setLocations(d.locations);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load locations'));
  }, []);

  const runPlan = async () => {
    setError(null);
    if (originId === destinationId) {
      setError('Origin and destination must be different corridor locations.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiPost<PlanResponse>('/api/plan', {
        origin_id: originId,
        destination_id: destinationId,
        travel_date: travelDate,
        departure_time: departureTime,
        vehicle_type: vehicleType,
        return_date: returnDate || undefined,
      });
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to compute travel assessment');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (locations.length > 0 && !result) {
      runPlan();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locations]);

  const selectableLocations = locations.filter((l) => l.latitude !== null);

  return (
    <div className="space-y-6">
      {/* Input Form Panel */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-4 border-b border-[#EEF1ED]">
          <div>
            <h2 className="text-lg font-semibold text-[#172B21]">
              Smart Journey Risk Assessment
            </h2>
            <p className="text-xs text-[#5C6760] mt-0.5">
              Assess weather exposure, historical landslide density, and structural corridor restrictions for Dehradun–Mussoorie travel.
            </p>
          </div>
          {result && (
            <button
              onClick={() => downloadTravelAssessmentPdf(result)}
              className="inline-flex items-center gap-2 rounded-md border border-[#D2D7D3] bg-white px-3.5 py-2 text-xs font-medium text-[#172B21] hover:bg-[#F7F8F6] transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Assessment PDF</span>
            </button>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runPlan();
          }}
          className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4"
        >
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Starting Location
            </label>
            <select
              value={originId}
              onChange={(e) => setOriginId(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm text-[#172B21] focus:border-[#496B59] focus:outline-none"
            >
              {selectableLocations.map((loc) => (
                <option key={loc.feature_id} value={loc.feature_id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Destination
            </label>
            <select
              value={destinationId}
              onChange={(e) => setDestinationId(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm text-[#172B21] focus:border-[#496B59] focus:outline-none"
            >
              {selectableLocations.map((loc) => (
                <option key={loc.feature_id} value={loc.feature_id}>
                  {loc.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Travel Date
            </label>
            <input
              type="date"
              value={travelDate}
              onChange={(e) => setTravelDate(e.target.value)}
              required
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm font-mono-tabular text-[#172B21] focus:border-[#496B59] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Departure Time (IST)
            </label>
            <input
              type="time"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              required
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm font-mono-tabular text-[#172B21] focus:border-[#496B59] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Vehicle Type
            </label>
            <select
              value={vehicleType}
              onChange={(e) => setVehicleType(e.target.value as VehicleType)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm text-[#172B21] focus:border-[#496B59] focus:outline-none"
            >
              <option value="light_car">Light Car / Hatchback / Sedan</option>
              <option value="suv">SUV / 4x4 Light Passenger</option>
              <option value="two_wheeler">Two-Wheeler</option>
              <option value="heavy_vehicle">Heavy Vehicle / Bus / Truck</option>
            </select>
          </div>

          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-[#172B21] mb-1">
              Optional Return Date
            </label>
            <input
              type="date"
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              className="w-full rounded-md border border-[#D2D7D3] bg-white px-3 py-2 text-sm font-mono-tabular text-[#172B21] focus:border-[#496B59] focus:outline-none"
            />
          </div>

          <div className="lg:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-md bg-[#496B59] px-4 py-2 text-sm font-medium text-white hover:bg-[#3B5748] disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              {loading ? 'Calculating Assessment...' : 'Assess Travel Risk'}
            </button>
          </div>
        </form>

        {error && (
          <div className="mt-4 rounded-md border border-[#E2B0B0] bg-[#FBEAEA] px-3.5 py-2.5 text-xs text-[#7D2020]">
            {error}
          </div>
        )}
      </div>

      {/* Results View */}
      {result && (
        <div className="space-y-5">
          {/* Epistemic Distinction Banner */}
          <div className="rounded-lg border border-[#D6DDD7] bg-[#F2F4F1] p-4 text-xs text-[#415249] space-y-1">
            <div className="font-semibold text-[#172B21]">
              Data Provenance &amp; Distinction Notice
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <span>
                <strong>Weather Forecast:</strong>{' '}
                {result.data_provenance.forecast_status === 'available'
                  ? `Live Open-Meteo (${result.data_provenance.forecast_horizon_start} to ${result.data_provenance.forecast_horizon_end})`
                  : result.data_provenance.forecast_status === 'beyond_horizon'
                    ? `Unavailable (date outside horizon ${result.data_provenance.forecast_horizon_start}–${result.data_provenance.forecast_horizon_end})`
                    : 'Forecast API unavailable'}
              </span>
              <span>
                <strong>Historical Incidents:</strong> {result.data_provenance.historical_dataset_span}
              </span>
              <span>
                <strong>Risk Scoring:</strong> Transparent 4-factor weighted estimate
              </span>
            </div>
          </div>

          {/* Primary Route Summary + Weather */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-[#5C6760]">
                    Primary Route Assessment · {result.primary_route.route_id}
                  </div>
                  <h3 className="text-base font-semibold text-[#172B21] mt-0.5">
                    {result.origin.name} → {result.destination.name}
                  </h3>
                </div>
                <RiskLabel
                  level={result.primary_route.risk_level}
                  score={result.primary_route.overall_score}
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[#EEF1ED]">
                <div>
                  <div className="text-xs text-[#5C6760]">Overall Route Risk</div>
                  <div className="text-lg font-semibold font-mono-tabular text-[#172B21]">
                    {formatScore(result.primary_route.overall_score)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5C6760]">Distance-Weighted</div>
                  <div className="text-lg font-semibold font-mono-tabular text-[#172B21]">
                    {formatScore(result.primary_route.distance_weighted_score)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5C6760]">Max Segment Risk</div>
                  <div className="text-lg font-semibold font-mono-tabular text-[#94371B]">
                    {formatScore(result.primary_route.max_segment_score)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5C6760]">Historical Events</div>
                  <div className="text-lg font-semibold font-mono-tabular text-[#172B21]">
                    {result.primary_route.historical_landslide_exposure} slides ·{' '}
                    {result.primary_route.historical_closure_exposure} closures
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[#EEF1ED]">
                <div className="text-xs font-semibold text-[#172B21]">
                  Recommendations &amp; Assessment Rationale
                </div>
                <ul className="space-y-1 text-xs text-[#415249] list-disc pl-4">
                  {result.recommendation_summary.map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                  {result.primary_route.explanation.map((line, i) => (
                    <li key={`exp-${i}`}>{line}</li>
                  ))}
                </ul>
              </div>

              {result.return_date_assessment && (
                <div className="rounded-md border border-[#E2E6E1] bg-[#F7F8F6] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-semibold text-[#172B21]">
                      Return Date ({result.return_date_assessment.date}):
                    </span>{' '}
                    <span className="text-[#5C6760]">{result.return_date_assessment.note}</span>
                  </div>
                  <RiskLabel
                    level={result.return_date_assessment.risk_level}
                    score={result.return_date_assessment.score}
                  />
                </div>
              )}
            </div>

            {/* Weather Card */}
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
              <div className="text-xs text-[#5C6760]">
                {result.weather_summary.available
                  ? 'Forecast Weather (Open-Meteo)'
                  : 'Weather Availability'}
              </div>
              <h3 className="text-base font-semibold text-[#172B21]">
                {result.weather_summary.condition_label}
              </h3>

              {result.weather_summary.available ? (
                <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-[#EEF1ED]">
                  <div>
                    <div className="text-[#5C6760]">Departure Hr Rain</div>
                    <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                      {formatMm(result.weather_summary.departure_hour_rain_mm)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#5C6760]">24h Accumulation</div>
                    <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                      {formatMm(result.weather_summary.rain_24h_mm)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#5C6760]">72h Rolling Rain</div>
                    <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                      {formatMm(result.weather_summary.rain_72h_mm)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#5C6760]">Temp / Wind</div>
                    <div className="font-mono-tabular font-semibold text-sm text-[#172B21]">
                      {result.weather_summary.temp_c ?? 'N/A'}°C ·{' '}
                      {result.weather_summary.wind_kmh ?? 'N/A'} km/h
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-md border border-[#E5DA9E] bg-[#FBF7E6] p-3 text-xs text-[#7B6316]">
                  Weather forecast unavailable for {result.request.travel_date}. Open-Meteo covers{' '}
                  {result.data_provenance.forecast_horizon_start ?? 'N/A'} through{' '}
                  {result.data_provenance.forecast_horizon_end ?? 'N/A'}.
                </div>
              )}

              <div className="pt-2 border-t border-[#EEF1ED] text-xs space-y-1">
                <div className="text-[#5C6760] font-medium">
                  Experimental ML Corridor-Day Indicator
                </div>
                <div className="font-mono-tabular text-[#172B21]">
                  {result.experimental_ml.available
                    ? `${((result.experimental_ml.corridor_day_probability ?? 0) * 100).toFixed(1)}% estimated disruption similarity (Random Forest, n=58)`
                    : 'Unavailable (requires forecast window)'}
                </div>
                <div className="text-[11px] text-[#5C6760]">
                  {result.experimental_ml.model_note}
                </div>
              </div>
            </div>
          </div>

          {/* Explainable Risk Contribution Breakdown */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Factor Contribution Breakdown
              </h3>
              <p className="text-xs text-[#5C6760] mb-4">
                Transparent weighted methodology (35% Susceptibility, 30% Forecast Rain, 20% Disruption, 15% Vulnerability)
              </p>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={result.primary_route.contributions.map((c) => ({
                      factor: c.factor,
                      weighted: c.weighted_contribution ?? 0,
                      raw: c.raw_score ?? 0,
                    }))}
                    layout="vertical"
                    margin={{ left: 20, right: 20 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                    <XAxis type="number" domain={[0, 40]} tick={{ fontSize: 11, fill: '#5C6760' }} />
                    <YAxis
                      type="category"
                      dataKey="factor"
                      width={165}
                      tick={{ fontSize: 11, fill: '#172B21' }}
                    />
                    <Tooltip />
                    <Bar
                      dataKey="weighted"
                      name="Weighted Points Contributed"
                      fill="#496B59"
                      radius={[0, 3, 3, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-3 space-y-1.5 text-xs">
                {result.primary_route.contributions.map((c) => (
                  <div key={c.factor} className="flex justify-between gap-2 text-[#5C6760]">
                    <span>
                      <strong className="text-[#172B21]">{c.factor}</strong> ({c.weight_pct}%):{' '}
                      {c.detail}
                    </span>
                    <span className="font-mono-tabular shrink-0 text-[#172B21]">
                      {c.raw_score !== null ? `${c.raw_score}/100` : 'Unavailable'}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Segment-wise Risk Table */}
            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Segment-wise Risk Along Selected Corridor
              </h3>
              <p className="text-xs text-[#5C6760] mb-3">
                Individual road segments traversed between selected origin and destination
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E2E6E1] text-[#5C6760]">
                      <th className="py-2 pr-2 font-medium">Segment</th>
                      <th className="py-2 px-2 font-medium text-right">Len</th>
                      <th className="py-2 px-2 font-medium text-right">Events</th>
                      <th className="py-2 px-2 font-medium text-right">24h Rain</th>
                      <th className="py-2 pl-2 font-medium text-right">Classification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EEF1ED]">
                    {result.primary_route.segment_assessments.map((seg) => (
                      <tr key={seg.road_segment_id} className="hover:bg-[#F7F8F6]">
                        <td className="py-2 pr-2">
                          <div className="font-mono-tabular font-medium text-[#172B21]">
                            {seg.road_segment_id}
                          </div>
                          <div className="text-[11px] text-[#5C6760] line-clamp-1">
                            {seg.segment_name}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-right font-mono-tabular">
                          {seg.length_km} km
                        </td>
                        <td className="py-2 px-2 text-right font-mono-tabular">
                          {seg.landslide_count}
                        </td>
                        <td className="py-2 px-2 text-right font-mono-tabular">
                          {seg.rain_24h_mm !== null ? `${seg.rain_24h_mm} mm` : 'N/A'}
                        </td>
                        <td className="py-2 pl-2 text-right">
                          <RiskLabel level={seg.risk_level} score={seg.overall_score} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Alternative Routes + Missing Information */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 rounded-lg border border-[#E2E6E1] bg-white p-5">
              <h3 className="text-sm font-semibold text-[#172B21] mb-1">
                Alternative Routes Comparative Summary
              </h3>
              <p className="text-xs text-[#5C6760] mb-3">
                Alternate corridors are never labelled safe by default; structural restrictions are enforced explicitly.
              </p>
              <div className="divide-y divide-[#EEF1ED]">
                {result.alternative_routes.map((alt) => (
                  <div key={alt.route_id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5 max-w-xl">
                      <div className="text-xs font-semibold text-[#172B21]">
                        {alt.route_id} · {alt.route_name}
                      </div>
                      <div className="text-[11px] text-[#5C6760]">
                        Distance: <span className="font-mono-tabular">{alt.distance_km} km</span> · OSRM free-flow:{' '}
                        <span className="font-mono-tabular">{alt.est_freeflow_min ?? 'N/A'} min</span> ·{' '}
                        {alt.is_available ? 'Passable with caution' : 'Restricted / Not recommended'}
                      </div>
                      {alt.restriction_reasons.length > 0 && (
                        <div className="text-[11px] text-[#94371B]">
                          {alt.restriction_reasons[0]}
                        </div>
                      )}
                    </div>
                    <RiskLabel level={alt.risk_level} score={alt.overall_score} />
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#172B21]">
                <AlertTriangle className="h-4 w-4 text-[#8C5012]" />
                <span>Missing &amp; Unavailable Information</span>
              </div>
              <ul className="space-y-1.5 text-xs text-[#5C6760] list-disc pl-4">
                {result.missing_or_unavailable.map((m, i) => (
                  <li key={i}>{m}</li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
