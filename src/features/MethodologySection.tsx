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
import type { MLEvaluationReport } from '../types/pahaadsafe';

interface MethodologyPayload {
  disclaimer: string;
  risk_weights: { factor: string; weight_pct: number; basis: string }[];
  hard_restrictions: string[];
  ml_evaluation: MLEvaluationReport;
  rainfall_sources: {
    source: string;
    provider: string;
    temporal_resolution: string;
    spatial_resolution: string;
    access_status_phase2: string;
    limitations: string;
  }[];
  route_sources: {
    route_id: string;
    route: string;
    monsoon_safety_rating: string;
    heavy_vehicle_suitability: string;
    limitations: string;
  }[];
  data_quality: {
    missing_coordinates_count: number;
    missing_closure_duration_count: number;
    total_events: number;
    total_closures: number;
    total_control_dates: number;
    total_hourly_observations: number;
    date_span: string;
  };
}

export function MethodologySection() {
  const [data, setData] = useState<MethodologyPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<MethodologyPayload>('/api/methodology')
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : 'Failed to load methodology'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-96 rounded-lg border border-[#E2E6E1] bg-white animate-pulse" />;
  }

  if (error || !data) {
    return (
      <div className="rounded-lg border border-[#E2B0B0] bg-[#FBEAEA] p-4 text-sm text-[#7D2020]">
        Unable to load methodology: {error}
      </div>
    );
  }

  const ml = data.ml_evaluation;
  const primaryMl = ml.models[0];

  return (
    <div className="space-y-6">
      {/* Academic Disclaimer */}
      <div className="rounded-lg border border-[#D2D7D3] bg-white p-5 space-y-2">
        <div className="text-xs text-[#5C6760]">
          Scientific Transparency &amp; Scope Limitations
        </div>
        <h2 className="text-lg font-semibold text-[#172B21]">
          Risk Methodology, ML Baseline Evaluation &amp; Data Sources
        </h2>
        <p className="text-xs text-[#415249] leading-relaxed">{data.disclaimer}</p>
      </div>

      {/* Transparent Weighted Risk Index */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#172B21]">
            Operational 4-Factor Weighted Risk Index
          </h3>
          <div className="divide-y divide-[#EEF1ED]">
            {data.risk_weights.map((w) => (
              <div key={w.factor} className="py-2.5 flex items-start justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#172B21]">{w.factor}</div>
                  <div className="text-[#5C6760] mt-0.5">{w.basis}</div>
                </div>
                <span className="font-mono-tabular font-semibold text-[#496B59] shrink-0">
                  {w.weight_pct}%
                </span>
              </div>
            ))}
          </div>
          <div className="pt-2 border-t border-[#EEF1ED]">
            <div className="text-xs font-semibold text-[#172B21] mb-1">
              Hard Restriction &amp; Missing-Data Rules
            </div>
            <ul className="space-y-1 text-xs text-[#5C6760] list-disc pl-4">
              {data.hard_restrictions.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
            </ul>
          </div>
        </div>

        {/* Experimental ML Baseline Evaluation */}
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#172B21]">
              Experimental Machine Learning Baseline (LOYO-CV)
            </h3>
            <span className="text-[11px] font-mono-tabular text-[#8C5012]">
              EXPERIMENTAL · n={ml.dataset_size} ({ml.positive_events} events / {ml.negative_non_events} controls)
            </span>
          </div>
          <p className="text-xs text-[#5C6760]">
            {ml.validation_scheme}. {ml.target_leakage_note}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E2E6E1] text-[#5C6760]">
                  <th className="py-2 pr-2 font-medium">Model</th>
                  <th className="py-2 px-2 font-medium text-right">Prec</th>
                  <th className="py-2 px-2 font-medium text-right">Rec</th>
                  <th className="py-2 px-2 font-medium text-right">F1</th>
                  <th className="py-2 pl-2 font-medium text-right">ROC-AUC</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF1ED]">
                {ml.models.map((m) => (
                  <tr key={m.name}>
                    <td className="py-2 pr-2 font-medium text-[#172B21]">
                      <div>{m.name}</div>
                      <div className="text-[11px] font-mono-tabular text-[#5C6760]">
                        CM: TP={m.confusion_matrix.tp}, FP={m.confusion_matrix.fp}, TN={m.confusion_matrix.tn}, FN={m.confusion_matrix.fn}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right font-mono-tabular">{m.precision}</td>
                    <td className="py-2 px-2 text-right font-mono-tabular">{m.recall}</td>
                    <td className="py-2 px-2 text-right font-mono-tabular">{m.f1_score}</td>
                    <td className="py-2 pl-2 text-right font-mono-tabular font-semibold">
                      {m.roc_auc}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-[#EEF1ED]">
            <div className="text-xs font-semibold text-[#172B21] mb-1">
              Why the ML Classifier is Labelled Experimental
            </div>
            <ul className="space-y-1 text-xs text-[#5C6760] list-disc pl-4">
              {ml.limitations.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>

      {/* Feature Importance Chart */}
      {primaryMl && (
        <div className="rounded-lg border border-[#E2E6E1] bg-white p-5">
          <h3 className="text-sm font-semibold text-[#172B21] mb-1">
            Feature Importance ({primaryMl.name})
          </h3>
          <p className="text-xs text-[#5C6760] mb-3">
            Relative split importance across pre-event ECMWF IFS 9 km precipitation windows and seasonality
          </p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={primaryMl.feature_importance}
                layout="vertical"
                margin={{ left: 30, right: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E8ECE8" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#5C6760' }} />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={230}
                  tick={{ fontSize: 11, fill: '#172B21' }}
                />
                <Tooltip />
                <Bar dataKey="importance" name="Relative Importance" fill="#496B59" radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Data Sources & Quality Inventory */}
      <div className="rounded-lg border border-[#E2E6E1] bg-white p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[#172B21]">
          Rainfall &amp; Route Data Source Inventory (With Access &amp; Quality Audit)
        </h3>
        <div className="text-xs text-[#5C6760]">
          Missing pinpoint coordinates: <span className="font-mono-tabular font-semibold">{data.data_quality.missing_coordinates_count}</span> (LOC-005 Hanuman temple kept null and segment-linked) · Missing closure durations:{' '}
          <span className="font-mono-tabular font-semibold">{data.data_quality.missing_closure_duration_count}</span> of {data.data_quality.total_closures} closures kept null where exact clock hours were unverified.
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E2E6E1] text-[#5C6760]">
                <th className="py-2 pr-3 font-medium">Source</th>
                <th className="py-2 px-3 font-medium">Resolution</th>
                <th className="py-2 px-3 font-medium">Phase-2 Status</th>
                <th className="py-2 pl-3 font-medium">Known Limitations</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF1ED]">
              {data.rainfall_sources.map((rs) => (
                <tr key={rs.source} className="hover:bg-[#F7F8F6]">
                  <td className="py-2.5 pr-3 font-medium text-[#172B21]">
                    <div>{rs.source}</div>
                    <div className="text-[11px] text-[#5C6760]">{rs.provider}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono-tabular whitespace-nowrap">
                    {rs.temporal_resolution} · {rs.spatial_resolution}
                  </td>
                  <td className="py-2.5 px-3 font-mono-tabular text-[11px]">
                    {rs.access_status_phase2}
                  </td>
                  <td className="py-2.5 pl-3 text-[#5C6760] max-w-md">{rs.limitations}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
