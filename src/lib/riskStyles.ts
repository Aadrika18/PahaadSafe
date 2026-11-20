import type { RiskLevel } from '../types/pahaadsafe';

export interface RiskVisualStyle {
  hex: string;
  bgHex: string;
  borderHex: string;
  textHex: string;
  badgeClass: string;
  shortNote: string;
}

export const RISK_STYLES: Record<RiskLevel, RiskVisualStyle> = {
  Low: {
    hex: '#496B59',
    bgHex: '#EEF4F0',
    borderHex: '#C8D8CE',
    textHex: '#2F4D3D',
    badgeClass: 'bg-[#EEF4F0] text-[#2F4D3D] border-[#C8D8CE]',
    shortNote: 'Relatively favourable conditions',
  },
  Moderate: {
    hex: '#A18427',
    bgHex: '#FBF7E6',
    borderHex: '#E5DA9E',
    textHex: '#7B6316',
    badgeClass: 'bg-[#FBF7E6] text-[#7B6316] border-[#E5DA9E]',
    shortNote: 'Caution',
  },
  Elevated: {
    hex: '#B36B20',
    bgHex: '#FCF2E6',
    borderHex: '#E6C69C',
    textHex: '#8C5012',
    badgeClass: 'bg-[#FCF2E6] text-[#8C5012] border-[#E6C69C]',
    shortNote: 'Increased concern',
  },
  High: {
    hex: '#BD4B28',
    bgHex: '#FDF0EB',
    borderHex: '#E8BEB0',
    textHex: '#94371B',
    badgeClass: 'bg-[#FDF0EB] text-[#94371B] border-[#E8BEB0]',
    shortNote: 'Consider postponement',
  },
  'Very high': {
    hex: '#9B2C2C',
    bgHex: '#FBEAEA',
    borderHex: '#E2B0B0',
    textHex: '#7D2020',
    badgeClass: 'bg-[#FBEAEA] text-[#7D2020] border-[#E2B0B0]',
    shortNote: 'Significant risk indicators',
  },
  Unknown: {
    hex: '#646D68',
    bgHex: '#EFF1EE',
    borderHex: '#D0D5D1',
    textHex: '#4F5753',
    badgeClass: 'bg-[#EFF1EE] text-[#4F5753] border-[#D0D5D1]',
    shortNote: 'Insufficient data',
  },
};

export function getRiskStyle(level: RiskLevel): RiskVisualStyle {
  return RISK_STYLES[level] || RISK_STYLES.Unknown;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined || !Number.isFinite(score)) return 'Unavailable';
  return `${score}/100`;
}

export function formatMm(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unavailable';
  return `${val.toFixed(1)} mm`;
}
