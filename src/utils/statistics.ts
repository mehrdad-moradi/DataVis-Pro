export interface SummaryStats {
  n: number;
  mean: number;
  median: number;
  stdDev: number;
  stdErr: number;
  variance: number;
  min: number;
  max: number;
  p10: number;
  q1: number;
  q3: number;
  p90: number;
  iqr: number;
  ci95Low: number;
  ci95High: number;
  skewness: number;
  kurtosis: number;
}

export interface HistogramBin {
  x0: number;
  x1: number;
  count: number;
  rowIndices: number[];
}

export interface RegressionResult {
  n: number;
  slope: number;
  intercept: number;
  r: number;
  rSquared: number;
  adjRSquared: number;
  rmse: number;
  fStat: number;
  pValue: number;
  stdErrSlope: number;
  ssRegression: number;
  ssResidual: number;
  ssTotal: number;
  dfRegression: number;
  dfResidual: number;
  curvePoints: Array<{ x: number; y: number; ciLow: number; ciHigh: number }>;
  residuals: Array<{ x: number; y: number; fitted: number; residual: number }>;
}

export interface QuadraticResult {
  n: number;
  a: number; // x^2
  b: number; // x
  c: number; // intercept
  rSquared: number;
  rmse: number;
  curvePoints: Array<{ x: number; y: number }>;
}

export interface BoxPlotStats {
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  whiskerLow: number;
  whiskerHigh: number;
  outliers: number[];
}

export interface ControlChartResult {
  mean: number;
  mrBar: number;
  ucl: number;
  lcl: number;
  sigma: number;
  outOfControlIndices: number[];
  movingRanges: number[];
}

export interface CorrelationCell {
  rowCol: string;
  colCol: string;
  r: number;
  n: number;
  pValue: number;
}

export function quantileSorted(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function computeSummaryStats(rawValues: number[]): SummaryStats | null {
  const values = rawValues.filter((v) => Number.isFinite(v));
  const n = values.length;
  if (n === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const sum = values.reduce((acc, v) => acc + v, 0);
  const mean = sum / n;

  const sqDiffs = values.reduce((acc, v) => acc + (v - mean) ** 2, 0);
  const variance = n > 1 ? sqDiffs / (n - 1) : 0;
  const stdDev = Math.sqrt(variance);
  const stdErr = n > 0 ? stdDev / Math.sqrt(n) : 0;

  // Approximate 95% two-sided t critical value (exact for large n, adjusted for small df)
  const tCrit = approximateT95(Math.max(1, n - 1));
  const ci95Low = mean - tCrit * stdErr;
  const ci95High = mean + tCrit * stdErr;

  const q1 = quantileSorted(sorted, 0.25);
  const median = quantileSorted(sorted, 0.5);
  const q3 = quantileSorted(sorted, 0.75);
  const p10 = quantileSorted(sorted, 0.1);
  const p90 = quantileSorted(sorted, 0.9);
  const iqr = q3 - q1;

  let skewness = 0;
  let kurtosis = 0;
  if (n > 2 && stdDev > 0) {
    const m3 = values.reduce((acc, v) => acc + ((v - mean) / stdDev) ** 3, 0);
    skewness = (n / ((n - 1) * (n - 2))) * m3;
  }
  if (n > 3 && stdDev > 0) {
    const m4 = values.reduce((acc, v) => acc + ((v - mean) / stdDev) ** 4, 0);
    kurtosis =
      ((n * (n + 1)) / ((n - 1) * (n - 2) * (n - 3))) * m4 -
      (3 * (n - 1) ** 2) / ((n - 2) * (n - 3));
  }

  return {
    n,
    mean,
    median,
    stdDev,
    stdErr,
    variance,
    min: sorted[0],
    max: sorted[n - 1],
    p10,
    q1,
    q3,
    p90,
    iqr,
    ci95Low,
    ci95High,
    skewness,
    kurtosis,
  };
}

export function approximateT95(df: number): number {
  if (df <= 1) return 12.706;
  if (df === 2) return 4.303;
  if (df === 3) return 3.182;
  if (df === 4) return 2.776;
  if (df === 5) return 2.571;
  if (df <= 10) return 2.228 + (10 - df) * 0.068;
  if (df <= 30) return 2.042 + ((30 - df) / 20) * 0.186;
  return 1.96 + 2.3 / df;
}

/**
 * Approximation of two-tailed p-value from t-statistic using normal/Student approximation.
 */
export function approximateTwoTailedPFromT(tAbs: number, df: number): number {
  if (!Number.isFinite(tAbs) || df <= 0) return 1;
  if (tAbs === 0) return 1;
  // Convert t to effective z via Cornish-Fisher / Wallace approximation
  const z =
    df > 30
      ? tAbs
      : tAbs * (1 - 1 / (4 * df)) / Math.sqrt(1 + (tAbs * tAbs) / (2 * df));
  const pOneTail = 0.5 * erfc(z / Math.SQRT2);
  return Math.max(0, Math.min(1, 2 * pOneTail));
}

function erfc(x: number): number {
  // Abramowitz and Stegun 7.1.26
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const ans =
    t *
    Math.exp(
      -z * z -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t *
                                  (1.48851587 +
                                    t * (-0.82215223 + t * 0.17087277))))))))
    );
  return x >= 0 ? ans : 2 - ans;
}

export function computeHistogram(
  indexedValues: Array<{ value: number; rowIndex: number }>,
  requestedBins?: number
): HistogramBin[] {
  const valid = indexedValues.filter((item) => Number.isFinite(item.value));
  if (valid.length === 0) return [];

  let min = Infinity;
  let max = -Infinity;
  for (const item of valid) {
    if (item.value < min) min = item.value;
    if (item.value > max) max = item.value;
  }

  if (min === max) {
    return [
      {
        x0: min - 0.5,
        x1: max + 0.5,
        count: valid.length,
        rowIndices: valid.map((v) => v.rowIndex),
      },
    ];
  }

  const binCount =
    requestedBins ?? Math.max(6, Math.min(18, Math.ceil(Math.log2(valid.length) + 1)));
  const step = (max - min) / binCount;
  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, i) => ({
    x0: min + i * step,
    x1: min + (i + 1) * step,
    count: 0,
    rowIndices: [],
  }));

  for (const item of valid) {
    let idx = Math.floor((item.value - min) / step);
    if (idx >= binCount) idx = binCount - 1;
    if (idx < 0) idx = 0;
    bins[idx].count += 1;
    bins[idx].rowIndices.push(item.rowIndex);
  }

  return bins;
}

export function computeBoxPlotStats(rawValues: number[]): BoxPlotStats | null {
  const values = rawValues.filter((v) => Number.isFinite(v));
  const n = values.length;
  if (n === 0) return null;

  const sorted = [...values].sort((a, b) => a - b);
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const q1 = quantileSorted(sorted, 0.25);
  const median = quantileSorted(sorted, 0.5);
  const q3 = quantileSorted(sorted, 0.75);
  const iqr = q3 - q1;

  const lowerFence = q1 - 1.5 * iqr;
  const upperFence = q3 + 1.5 * iqr;

  let whiskerLow = sorted[n - 1];
  let whiskerHigh = sorted[0];
  const outliers: number[] = [];

  for (const v of sorted) {
    if (v < lowerFence || v > upperFence) {
      outliers.push(v);
    } else {
      if (v < whiskerLow) whiskerLow = v;
      if (v > whiskerHigh) whiskerHigh = v;
    }
  }

  if (whiskerLow > whiskerHigh) {
    whiskerLow = sorted[0];
    whiskerHigh = sorted[n - 1];
  }

  return {
    n,
    min: sorted[0],
    q1,
    median,
    q3,
    max: sorted[n - 1],
    mean,
    whiskerLow,
    whiskerHigh,
    outliers,
  };
}

export function computeLinearRegression(
  xs: number[],
  ys: number[]
): RegressionResult | null {
  const pairs: Array<[number, number]> = [];
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      pairs.push([xs[i], ys[i]]);
    }
  }
  const n = pairs.length;
  if (n < 3) return null;

  const meanX = pairs.reduce((s, p) => s + p[0], 0) / n;
  const meanY = pairs.reduce((s, p) => s + p[1], 0) / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  let minX = Infinity;
  let maxX = -Infinity;

  for (const [x, y] of pairs) {
    const dx = x - meanX;
    const dy = y - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }

  if (sxx === 0) return null;

  const slope = sxy / sxx;
  const intercept = meanY - slope * meanX;
  const r = syy > 0 ? sxy / Math.sqrt(sxx * syy) : 0;
  const rSquared = r * r;

  const residuals = pairs.map(([x, y]) => {
    const fitted = intercept + slope * x;
    return { x, y, fitted, residual: y - fitted };
  });

  const ssResidual = residuals.reduce((s, item) => s + item.residual ** 2, 0);
  const ssTotal = syy;
  const ssRegression = Math.max(0, ssTotal - ssResidual);

  const dfRegression = 1;
  const dfResidual = n - 2;
  const msResidual = dfResidual > 0 ? ssResidual / dfResidual : 0;
  const rmse = Math.sqrt(msResidual);
  const adjRSquared =
    dfResidual > 0 && ssTotal > 0 ? 1 - (1 - rSquared) * ((n - 1) / dfResidual) : rSquared;

  const stdErrSlope = Math.sqrt(msResidual / sxx);
  const tStat = stdErrSlope > 0 ? Math.abs(slope / stdErrSlope) : 0;
  const fStat = msResidual > 0 ? ssRegression / msResidual : 0;
  const pValue = approximateTwoTailedPFromT(tStat, dfResidual);

  const tCrit = approximateT95(dfResidual);
  const curveSteps = 32;
  const curvePoints: Array<{ x: number; y: number; ciLow: number; ciHigh: number }> = [];
  for (let i = 0; i <= curveSteps; i++) {
    const x = minX + ((maxX - minX) * i) / curveSteps;
    const y = intercept + slope * x;
    const seMean = rmse * Math.sqrt(1 / n + ((x - meanX) ** 2) / sxx);
    curvePoints.push({
      x,
      y,
      ciLow: y - tCrit * seMean,
      ciHigh: y + tCrit * seMean,
    });
  }

  return {
    n,
    slope,
    intercept,
    r,
    rSquared,
    adjRSquared,
    rmse,
    fStat,
    pValue,
    stdErrSlope,
    ssRegression,
    ssResidual,
    ssTotal,
    dfRegression,
    dfResidual,
    curvePoints,
    residuals,
  };
}

export function computeQuadraticRegression(
  xs: number[],
  ys: number[]
): QuadraticResult | null {
  const pairs: Array<[number, number]> = [];
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      pairs.push([xs[i], ys[i]]);
    }
  }
  const n = pairs.length;
  if (n < 4) return null;

  // Center x around meanX for numerical stability
  const meanX = pairs.reduce((s, p) => s + p[0], 0) / n;
  let minX = Infinity;
  let maxX = -Infinity;

  let s0 = n;
  let s1 = 0;
  let s2 = 0;
  let s3 = 0;
  let s4 = 0;
  let t0 = 0;
  let t1 = 0;
  let t2 = 0;

  for (const [x, y] of pairs) {
    const u = x - meanX;
    const u2 = u * u;
    s1 += u;
    s2 += u2;
    s3 += u2 * u;
    s4 += u2 * u2;
    t0 += y;
    t1 += u * y;
    t2 += u2 * y;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }

  // Solve 3x3 normal equations via Gaussian elimination
  const A = [
    [s0, s1, s2, t0],
    [s1, s2, s3, t1],
    [s2, s3, s4, t2],
  ];

  for (let col = 0; col < 3; col++) {
    let pivot = col;
    for (let r = col + 1; r < 3; r++) {
      if (Math.abs(A[r][col]) > Math.abs(A[pivot][col])) pivot = r;
    }
    if (Math.abs(A[pivot][col]) < 1e-12) return null;
    [A[col], A[pivot]] = [A[pivot], A[col]];
    const div = A[col][col];
    for (let j = col; j < 4; j++) A[col][j] /= div;
    for (let r = 0; r < 3; r++) {
      if (r === col) continue;
      const factor = A[r][col];
      for (let j = col; j < 4; j++) A[r][j] -= factor * A[col][j];
    }
  }

  const c0 = A[0][3];
  const c1 = A[1][3];
  const c2 = A[2][3];

  // Expand c0 + c1*(x-m) + c2*(x-m)^2 = c2*x^2 + (c1 - 2*c2*m)*x + (c0 - c1*m + c2*m^2)
  const a = c2;
  const b = c1 - 2 * c2 * meanX;
  const c = c0 - c1 * meanX + c2 * meanX * meanX;

  const meanY = t0 / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const [x, y] of pairs) {
    const fitted = a * x * x + b * x + c;
    ssRes += (y - fitted) ** 2;
    ssTot += (y - meanY) ** 2;
  }

  const rSquared = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : 0;
  const rmse = Math.sqrt(ssRes / Math.max(1, n - 3));

  const curvePoints: Array<{ x: number; y: number }> = [];
  const steps = 40;
  for (let i = 0; i <= steps; i++) {
    const x = minX + ((maxX - minX) * i) / steps;
    curvePoints.push({ x, y: a * x * x + b * x + c });
  }

  return { n, a, b, c, rSquared, rmse, curvePoints };
}

function rankValues(values: number[]): number[] {
  const indexed = values.map((v, i) => ({ v, i })).sort((a, b) => a.v - b.v);
  const ranks = new Array<number>(values.length);
  let i = 0;
  while (i < indexed.length) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].v === indexed[i].v) {
      j++;
    }
    const avgRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) {
      ranks[indexed[k].i] = avgRank;
    }
    i = j + 1;
  }
  return ranks;
}

export function computeCorrelationPair(
  xs: number[],
  ys: number[],
  method: 'pearson' | 'spearman' = 'pearson'
): { r: number; n: number; pValue: number } {
  const pairedX: number[] = [];
  const pairedY: number[] = [];
  const len = Math.min(xs.length, ys.length);
  for (let i = 0; i < len; i++) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i])) {
      pairedX.push(xs[i]);
      pairedY.push(ys[i]);
    }
  }
  const n = pairedX.length;
  if (n < 3) return { r: NaN, n, pValue: NaN };

  const ux = method === 'spearman' ? rankValues(pairedX) : pairedX;
  const uy = method === 'spearman' ? rankValues(pairedY) : pairedY;

  const meanX = ux.reduce((s, v) => s + v, 0) / n;
  const meanY = uy.reduce((s, v) => s + v, 0) / n;

  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = ux[i] - meanX;
    const dy = uy[i] - meanY;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }

  if (sxx === 0 || syy === 0) return { r: 0, n, pValue: 1 };
  const r = Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
  if (Math.abs(r) >= 0.999999) return { r, n, pValue: 0 };

  const tStat = Math.abs(r) * Math.sqrt((n - 2) / (1 - r * r));
  const pValue = approximateTwoTailedPFromT(tStat, n - 2);
  return { r, n, pValue };
}

export function computeControlLimits(rawValues: number[]): ControlChartResult | null {
  const values = rawValues.filter((v) => Number.isFinite(v));
  const n = values.length;
  if (n < 2) return null;

  const mean = values.reduce((s, v) => s + v, 0) / n;
  const movingRanges: number[] = [];
  for (let i = 1; i < n; i++) {
    movingRanges.push(Math.abs(values[i] - values[i - 1]));
  }
  const mrBar = movingRanges.reduce((s, v) => s + v, 0) / movingRanges.length;
  // d2 constant for moving range of size 2 is 1.128
  const sigma = mrBar / 1.128;
  const ucl = mean + 3 * sigma;
  const lcl = mean - 3 * sigma;

  const outOfControlIndices: number[] = [];
  for (let i = 0; i < n; i++) {
    if (values[i] > ucl || values[i] < lcl) {
      outOfControlIndices.push(i);
    }
  }

  return { mean, mrBar, ucl, lcl, sigma, outOfControlIndices, movingRanges };
}

export function formatStat(val: number | null | undefined, digits = 3): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  if (Math.abs(val) >= 10000) return val.toLocaleString('en-US', { maximumFractionDigits: 1 });
  if (Math.abs(val) > 0 && Math.abs(val) < 0.001) return val.toExponential(2);
  return val.toFixed(digits);
}

export function formatPValue(p: number): string {
  if (!Number.isFinite(p)) return '—';
  if (p < 0.0001) return '< .0001*';
  return p.toFixed(4) + (p < 0.05 ? '*' : '');
}
