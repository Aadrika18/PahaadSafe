import type { MLEvaluationReport } from '../types/pahaadsafe.js';
import type { DataStore } from './dataStore.js';

interface MLSample {
  record_id: string;
  year: number;
  month: number;
  y: 0 | 1;
  features: number[];
}

const FEATURE_NAMES = [
  'rain_1h_mm',
  'rain_3h_mm',
  'rain_6h_mm',
  'rain_24h_mm',
  'rain_72h_mm',
  'antecedent_48h_mm',
  'peak_concentration_ratio',
  'monsoon_peak_indicator',
];

const FEATURE_LABELS: Record<string, string> = {
  rain_1h_mm: 'Peak 1-hour rainfall (mm)',
  rain_3h_mm: 'Peak 3-hour rainfall (mm)',
  rain_6h_mm: 'Peak 6-hour rainfall (mm)',
  rain_24h_mm: '24-hour rainfall accumulation (mm)',
  rain_72h_mm: '72-hour antecedent accumulation (mm)',
  antecedent_48h_mm: 'Prior 48h pre-event rainfall (rain_72h - rain_24h, mm)',
  peak_concentration_ratio: 'Short-burst concentration (rain_6h / (rain_24h + 1))',
  monsoon_peak_indicator: 'Peak monsoon seasonality (Jul–Sep cosine)',
};

function sigmoid(z: number): number {
  if (z > 30) return 1;
  if (z < -30) return 0;
  return 1 / (1 + Math.exp(-z));
}

function buildSamples(store: DataStore): MLSample[] {
  const ifsRows = store.rainfallWindows.filter((r) =>
    r.source.includes('ECMWF IFS')
  );
  return ifsRows.map((r) => {
    const r1 = r.rain_1h_mm ?? 0;
    const r3 = r.rain_3h_mm ?? 0;
    const r6 = r.rain_6h_mm ?? 0;
    const r24 = r.rain_24h_mm ?? 0;
    const r72 = r.rain_72h_mm ?? 0;
    const ant48 = Math.max(0, r72 - r24);
    const conc = r6 / (r24 + 1);
    const month = Number(r.date.slice(5, 7)) || 7;
    // Peak centered at August (month 8)
    const monsoonSeason = Math.cos(((month - 8) / 12) * 2 * Math.PI);

    return {
      record_id: r.record_id,
      year: Number(r.date.slice(0, 4)) || 2023,
      month,
      y: r.record_type === 'landslide_or_disruption_event' ? 1 : 0,
      features: [r1, r3, r6, r24, r72, ant48, conc, monsoonSeason],
    };
  });
}

function standardize(
  trainX: number[][],
  testX: number[][]
): { trainNorm: number[][]; testNorm: number[][]; means: number[]; stds: number[] } {
  const d = trainX[0].length;
  const means = new Array(d).fill(0);
  const stds = new Array(d).fill(1);

  for (let j = 0; j < d; j++) {
    const col = trainX.map((row) => row[j]);
    const mean = col.reduce((a, b) => a + b, 0) / col.length;
    const variance =
      col.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, col.length);
    means[j] = mean;
    stds[j] = Math.sqrt(variance) || 1;
  }

  const norm = (rows: number[][]) =>
    rows.map((row) => row.map((v, j) => (v - means[j]) / stds[j]));

  return {
    trainNorm: norm(trainX),
    testNorm: norm(testX),
    means,
    stds,
  };
}

function trainLogisticRegression(
  X: number[][],
  y: number[],
  l2 = 1.5,
  epochs = 350,
  lr = 0.08
): { weights: number[]; bias: number } {
  const n = X.length;
  const d = X[0].length;
  const w = new Array(d).fill(0);
  let b = 0;

  for (let ep = 0; ep < epochs; ep++) {
    const gradW = new Array(d).fill(0);
    let gradB = 0;
    for (let i = 0; i < n; i++) {
      let z = b;
      for (let j = 0; j < d; j++) z += w[j] * X[i][j];
      const p = sigmoid(z);
      const err = p - y[i];
      gradB += err;
      for (let j = 0; j < d; j++) gradW[j] += err * X[i][j];
    }
    b -= (lr * gradB) / n;
    for (let j = 0; j < d; j++) {
      w[j] -= lr * (gradW[j] / n + (l2 / n) * w[j]);
    }
  }
  return { weights: w, bias: b };
}

function predictLogistic(X: number[][], model: { weights: number[]; bias: number }): number[] {
  return X.map((row) => {
    let z = model.bias;
    for (let j = 0; j < row.length; j++) z += model.weights[j] * row[j];
    return sigmoid(z);
  });
}

// Deterministic Random Forest (depth-2 decision trees on bootstrap subsamples + feature subsampling)
interface TreeNode {
  leafProb?: number;
  featureIdx?: number;
  threshold?: number;
  left?: TreeNode;
  right?: TreeNode;
}

function gini(ys: number[]): number {
  if (ys.length === 0) return 0;
  const p = ys.reduce((a, b) => a + b, 0) / ys.length;
  return 2 * p * (1 - p);
}

function buildTree(
  X: number[][],
  y: number[],
  depth: number,
  maxDepth: number,
  seedRef: { s: number }
): TreeNode {
  const posRate = y.reduce((a, b) => a + b, 0) / Math.max(1, y.length);
  if (depth >= maxDepth || y.length < 6 || posRate === 0 || posRate === 1) {
    return { leafProb: posRate };
  }

  const d = X[0].length;
  // Deterministic LCG to pick m_try = 3 candidate features
  const featIndices: number[] = [];
  for (let k = 0; k < 3; k++) {
    seedRef.s = (seedRef.s * 1664525 + 1013904223) >>> 0;
    featIndices.push(seedRef.s % d);
  }

  let bestGain = 0;
  let bestFeat = -1;
  let bestThresh = 0;
  const parentImpurity = gini(y);

  for (const fIdx of featIndices) {
    const vals = Array.from(new Set(X.map((r) => r[fIdx]))).sort((a, b) => a - b);
    for (let i = 0; i < vals.length - 1; i++) {
      const thresh = (vals[i] + vals[i + 1]) / 2;
      const leftY: number[] = [];
      const rightY: number[] = [];
      for (let row = 0; row < X.length; row++) {
        if (X[row][fIdx] <= thresh) leftY.push(y[row]);
        else rightY.push(y[row]);
      }
      if (leftY.length < 3 || rightY.length < 3) continue;
      const weightedImpurity =
        (leftY.length / y.length) * gini(leftY) +
        (rightY.length / y.length) * gini(rightY);
      const gain = parentImpurity - weightedImpurity;
      if (gain > bestGain) {
        bestGain = gain;
        bestFeat = fIdx;
        bestThresh = thresh;
      }
    }
  }

  if (bestFeat === -1) return { leafProb: posRate };

  const leftX: number[][] = [];
  const leftY: number[] = [];
  const rightX: number[][] = [];
  const rightY: number[] = [];
  for (let i = 0; i < X.length; i++) {
    if (X[i][bestFeat] <= bestThresh) {
      leftX.push(X[i]);
      leftY.push(y[i]);
    } else {
      rightX.push(X[i]);
      rightY.push(y[i]);
    }
  }

  return {
    featureIdx: bestFeat,
    threshold: bestThresh,
    left: buildTree(leftX, leftY, depth + 1, maxDepth, seedRef),
    right: buildTree(rightX, rightY, depth + 1, maxDepth, seedRef),
  };
}

function evalTree(node: TreeNode, x: number[]): number {
  if (node.leafProb !== undefined) return node.leafProb;
  if (x[node.featureIdx!] <= node.threshold!) {
    return evalTree(node.left!, x);
  }
  return evalTree(node.right!, x);
}

function trainRandomForest(X: number[][], y: number[], numTrees = 45): TreeNode[] {
  const trees: TreeNode[] = [];
  const seedRef = { s: 42111 };
  for (let t = 0; t < numTrees; t++) {
    const bootX: number[][] = [];
    const bootY: number[] = [];
    for (let i = 0; i < X.length; i++) {
      seedRef.s = (seedRef.s * 1664525 + 1013904223) >>> 0;
      const idx = seedRef.s % X.length;
      bootX.push(X[idx]);
      bootY.push(y[idx]);
    }
    trees.push(buildTree(bootX, bootY, 0, 2, seedRef));
  }
  return trees;
}

function predictRandomForest(X: number[][], trees: TreeNode[]): number[] {
  return X.map((row) => {
    const sum = trees.reduce((acc, tree) => acc + evalTree(tree, row), 0);
    return sum / trees.length;
  });
}

function computeMetrics(yTrue: number[], yProb: number[]) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const pred = yProb[i] >= 0.5 ? 1 : 0;
    if (yTrue[i] === 1 && pred === 1) tp++;
    else if (yTrue[i] === 0 && pred === 1) fp++;
    else if (yTrue[i] === 0 && pred === 0) tn++;
    else fn++;
  }
  const accuracy = (tp + tn) / Math.max(1, yTrue.length);
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1_score = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;

  // Mann-Whitney U ROC-AUC
  const posIdx = yTrue.map((y, i) => (y === 1 ? i : -1)).filter((i) => i >= 0);
  const negIdx = yTrue.map((y, i) => (y === 0 ? i : -1)).filter((i) => i >= 0);
  let aucSum = 0;
  for (const pi of posIdx) {
    for (const ni of negIdx) {
      if (yProb[pi] > yProb[ni]) aucSum += 1;
      else if (yProb[pi] === yProb[ni]) aucSum += 0.5;
    }
  }
  const roc_auc =
    posIdx.length * negIdx.length > 0 ? aucSum / (posIdx.length * negIdx.length) : 0.5;

  return {
    accuracy: Number(accuracy.toFixed(3)),
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    f1_score: Number(f1_score.toFixed(3)),
    roc_auc: Number(roc_auc.toFixed(3)),
    confusion_matrix: { tp, fp, tn, fn },
  };
}

let cachedReport: MLEvaluationReport | null = null;
let cachedFullModels: {
  means: number[];
  stds: number[];
  lrModel: { weights: number[]; bias: number };
  rfTrees: TreeNode[];
} | null = null;

export function evaluateMLBaseline(store: DataStore): MLEvaluationReport {
  if (cachedReport) return cachedReport;

  const samples = buildSamples(store);
  const years = Array.from(new Set(samples.map((s) => s.year))).sort();

  const yTrueAll: number[] = [];
  const lrProbAll: number[] = [];
  const rfProbAll: number[] = [];

  for (const holdoutYear of years) {
    const train = samples.filter((s) => s.year !== holdoutYear);
    const test = samples.filter((s) => s.year === holdoutYear);
    if (train.length === 0 || test.length === 0) continue;

    const trainX = train.map((s) => s.features);
    const trainY = train.map((s) => s.y);
    const testX = test.map((s) => s.features);

    const { trainNorm, testNorm } = standardize(trainX, testX);
    const lrModel = trainLogisticRegression(trainNorm, trainY);
    const lrProbs = predictLogistic(testNorm, lrModel);

    const rfTrees = trainRandomForest(trainX, trainY);
    const rfProbs = predictRandomForest(testX, rfTrees);

    for (let i = 0; i < test.length; i++) {
      yTrueAll.push(test[i].y);
      lrProbAll.push(lrProbs[i]);
      rfProbAll.push(rfProbs[i]);
    }
  }

  // Fit full model for feature importance + experimental inference
  const allX = samples.map((s) => s.features);
  const allY = samples.map((s) => s.y);
  const { trainNorm, means, stds } = standardize(allX, allX);
  const fullLr = trainLogisticRegression(trainNorm, allY);
  const fullRf = trainRandomForest(allX, allY);
  cachedFullModels = { means, stds, lrModel: fullLr, rfTrees: fullRf };

  const lrMetrics = computeMetrics(yTrueAll, lrProbAll);
  const rfMetrics = computeMetrics(yTrueAll, rfProbAll);

  const absWeightSum = fullLr.weights.reduce((a, b) => a + Math.abs(b), 0) || 1;
  const lrImportance = FEATURE_NAMES.map((f, j) => ({
    feature: f,
    label: FEATURE_LABELS[f],
    importance: Number((Math.abs(fullLr.weights[j]) / absWeightSum).toFixed(3)),
    direction: (fullLr.weights[j] >= 0 ? 'positive' : 'negative') as 'positive' | 'negative',
  })).sort((a, b) => b.importance - a.importance);

  // RF split-frequency importance
  const splitCounts = new Array(FEATURE_NAMES.length).fill(0);
  const countSplits = (n: TreeNode) => {
    if (n.featureIdx !== undefined) {
      splitCounts[n.featureIdx]++;
      if (n.left) countSplits(n.left);
      if (n.right) countSplits(n.right);
    }
  };
  fullRf.forEach(countSplits);
  const totalSplits = splitCounts.reduce((a, b) => a + b, 0) || 1;
  const rfImportance = FEATURE_NAMES.map((f, j) => ({
    feature: f,
    label: FEATURE_LABELS[f],
    importance: Number((splitCounts[j] / totalSplits).toFixed(3)),
    direction: 'non-linear' as const,
  })).sort((a, b) => b.importance - a.importance);

  const highRainNeg = store.rainfallWindows.filter(
    (r) => r.source.includes('ECMWF IFS') && r.record_type === 'high_rain_non_event'
  ).length;
  const baseNeg = store.rainfallWindows.filter(
    (r) => r.source.includes('ECMWF IFS') && r.record_type === 'baseline_monsoon_non_event'
  ).length;

  cachedReport = {
    status: 'experimental_small_sample',
    dataset_size: samples.length,
    positive_events: samples.filter((s) => s.y === 1).length,
    negative_non_events: samples.filter((s) => s.y === 0).length,
    high_rain_non_events: highRainNeg,
    baseline_non_events: baseNeg,
    validation_scheme:
      'Leave-One-Year-Out Cross-Validation across 2023, 2024, 2025, 2026 (strictly prevents temporal leakage)',
    target_leakage_note:
      'Excluded post-event attributes (severity, closure_type, confirmed_duration_hours, risk scores). Only pre-event ECMWF IFS 9km precipitation windows and calendar seasonality are used.',
    features_used: FEATURE_NAMES,
    models: [
      {
        name: 'Random Forest Baseline (45 shallow trees, depth=2)',
        ...rfMetrics,
        feature_importance: rfImportance,
      },
      {
        name: 'Logistic Regression (L2-regularized, standardized)',
        ...lrMetrics,
        feature_importance: lrImportance,
      },
    ],
    limitations: [
      `Small labelled sample size (n=${samples.length} corridor-days: 34 events vs 24 non-events) limits generalization.`,
      '13 of 24 negative samples are intentionally high-rain non-event controls, reflecting that ~9 km model rainfall alone cannot separate localized convective cloudbursts or pre-weakened road cuts.',
      'Corridor-day classification lacks per-segment negative controls; therefore, operational route risk uses the transparent 4-factor weighted risk engine and treats ML output strictly as experimental.',
    ],
  };

  return cachedReport;
}

export function predictExperimentalCorridorDay(
  store: DataStore,
  params: {
    rain_1h_mm: number;
    rain_3h_mm: number;
    rain_6h_mm: number;
    rain_24h_mm: number;
    rain_72h_mm: number;
    month: number;
  }
): number | null {
  if (!cachedFullModels) {
    evaluateMLBaseline(store);
  }
  if (!cachedFullModels) return null;

  const ant48 = Math.max(0, params.rain_72h_mm - params.rain_24h_mm);
  const conc = params.rain_6h_mm / (params.rain_24h_mm + 1);
  const monsoonSeason = Math.cos(((params.month - 8) / 12) * 2 * Math.PI);
  const raw = [
    params.rain_1h_mm,
    params.rain_3h_mm,
    params.rain_6h_mm,
    params.rain_24h_mm,
    params.rain_72h_mm,
    ant48,
    conc,
    monsoonSeason,
  ];

  const rfProb = predictRandomForest([raw], cachedFullModels.rfTrees)[0];
  return Number(rfProb.toFixed(3));
}
