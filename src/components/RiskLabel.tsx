import type { RiskLevel } from '../types/pahaadsafe';
import { getRiskStyle } from '../lib/riskStyles';

interface RiskLabelProps {
  level: RiskLevel;
  score?: number | null;
  compact?: boolean;
}

export function RiskLabel({ level, score, compact = false }: RiskLabelProps) {
  const st = getRiskStyle(level);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap shrink-0 ${st.badgeClass}`}
    >
      <span
        className="h-2 w-2 rounded-xs shrink-0"
        style={{ backgroundColor: st.hex }}
        aria-hidden="true"
      />
      <span>{level}</span>
      {!compact && score !== undefined && score !== null && (
        <span className="font-mono-tabular opacity-85">{score}/100</span>
      )}
    </span>
  );
}
