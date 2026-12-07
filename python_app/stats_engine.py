"""
Statistical Discovery Engine for StatForge Studio (Python Desktop GUI).

Computes JMP-style summary statistics, quantiles, OLS & polynomial regressions
with 95% confidence bands, Pearson/Spearman correlation matrices, and I-MR
process control limits.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np
import pandas as pd
from scipy import stats


@dataclass
class SummaryStatistics:
    n: int
    mean: float
    median: float
    std_dev: float
    std_err: float
    ci95_low: float
    ci95_high: float
    minimum: float
    p10: float
    q1: float
    q3: float
    p90: float
    maximum: float
    skewness: float
    kurtosis: float


@dataclass
class LinearFitResult:
    n: int
    slope: float
    intercept: float
    r: float
    r_squared: float
    adj_r_squared: float
    rmse: float
    f_stat: float
    p_value: float
    x_grid: np.ndarray
    y_fit: np.ndarray
    ci_low: np.ndarray
    ci_high: np.ndarray


@dataclass
class ControlChartStats:
    mean: float
    mr_bar: float
    sigma: float
    ucl: float
    lcl: float
    out_of_control_mask: np.ndarray


def compute_summary_stats(series: pd.Series) -> Optional[SummaryStatistics]:
    clean = pd.to_numeric(series, errors="coerce").dropna().to_numpy(dtype=float)
    n = len(clean)
    if n == 0:
        return None

    mean = float(np.mean(clean))
    std_dev = float(np.std(clean, ddof=1)) if n > 1 else 0.0
    std_err = std_dev / np.sqrt(n) if n > 0 else 0.0
    t_crit = float(stats.t.ppf(0.975, df=max(1, n - 1))) if n > 1 else 0.0
    q10, q25, q50, q75, q90 = np.percentile(clean, [10, 25, 50, 75, 90])

    return SummaryStatistics(
        n=n,
        mean=mean,
        median=float(q50),
        std_dev=std_dev,
        std_err=float(std_err),
        ci95_low=float(mean - t_crit * std_err),
        ci95_high=float(mean + t_crit * std_err),
        minimum=float(np.min(clean)),
        p10=float(q10),
        q1=float(q25),
        q3=float(q75),
        p90=float(q90),
        maximum=float(np.max(clean)),
        skewness=float(stats.skew(clean, bias=False)) if n > 2 else 0.0,
        kurtosis=float(stats.kurtosis(clean, bias=False)) if n > 3 else 0.0,
    )


def compute_linear_fit(x: pd.Series, y: pd.Series) -> Optional[LinearFitResult]:
    df = pd.DataFrame(
        {
            "x": pd.to_numeric(x, errors="coerce"),
            "y": pd.to_numeric(y, errors="coerce"),
        }
    ).dropna()

    n = len(df)
    if n < 3:
        return None

    xv = df["x"].to_numpy(dtype=float)
    yv = df["y"].to_numpy(dtype=float)
    if np.std(xv) == 0:
        return None

    reg = stats.linregress(xv, yv)
    fitted = reg.intercept + reg.slope * xv
    residuals = yv - fitted
    ss_res = float(np.sum(residuals**2))
    ss_tot = float(np.sum((yv - np.mean(yv)) ** 2))
    r_sq = float(reg.rvalue**2)
    adj_r_sq = 1.0 - (1.0 - r_sq) * (n - 1) / max(1, n - 2)
    rmse = float(np.sqrt(ss_res / max(1, n - 2)))
    ms_reg = max(0.0, ss_tot - ss_res)
    ms_res = ss_res / max(1, n - 2)
    f_stat = ms_reg / ms_res if ms_res > 0 else 0.0

    x_grid = np.linspace(float(np.min(xv)), float(np.max(xv)), 80)
    y_fit = reg.intercept + reg.slope * x_grid
    sxx = float(np.sum((xv - np.mean(xv)) ** 2))
    t_crit = float(stats.t.ppf(0.975, df=max(1, n - 2)))
    se_mean = rmse * np.sqrt(1.0 / n + ((x_grid - np.mean(xv)) ** 2) / sxx)

    return LinearFitResult(
        n=n,
        slope=float(reg.slope),
        intercept=float(reg.intercept),
        r=float(reg.rvalue),
        r_squared=r_sq,
        adj_r_squared=float(adj_r_sq),
        rmse=rmse,
        f_stat=float(f_stat),
        p_value=float(reg.pvalue),
        x_grid=x_grid,
        y_fit=y_fit,
        ci_low=y_fit - t_crit * se_mean,
        ci_high=y_fit + t_crit * se_mean,
    )


def compute_quadratic_fit(
    x: pd.Series, y: pd.Series
) -> Optional[Tuple[np.ndarray, np.ndarray, float, np.ndarray]]:
    df = pd.DataFrame(
        {
            "x": pd.to_numeric(x, errors="coerce"),
            "y": pd.to_numeric(y, errors="coerce"),
        }
    ).dropna()
    if len(df) < 4:
        return None
    xv = df["x"].to_numpy(dtype=float)
    yv = df["y"].to_numpy(dtype=float)
    coeffs = np.polyfit(xv, yv, 2)
    poly = np.poly1d(coeffs)
    y_hat = poly(xv)
    ss_res = float(np.sum((yv - y_hat) ** 2))
    ss_tot = float(np.sum((yv - np.mean(yv)) ** 2))
    r_sq = max(0.0, 1.0 - ss_res / ss_tot) if ss_tot > 0 else 0.0
    x_grid = np.linspace(float(np.min(xv)), float(np.max(xv)), 80)
    return x_grid, poly(x_grid), r_sq, coeffs


def compute_correlation_matrix(
    df: pd.DataFrame, numeric_cols: List[str], method: str = "pearson"
) -> pd.DataFrame:
    if not numeric_cols:
        return pd.DataFrame()
    return df[numeric_cols].apply(pd.to_numeric, errors="coerce").corr(method=method)


def compute_imr_control_limits(series: pd.Series) -> Optional[ControlChartStats]:
    vals = pd.to_numeric(series, errors="coerce").dropna().to_numpy(dtype=float)
    if len(vals) < 2:
        return None
    mean = float(np.mean(vals))
    mr = np.abs(np.diff(vals))
    mr_bar = float(np.mean(mr))
    sigma = mr_bar / 1.128  # d2 constant for moving range n=2
    ucl = mean + 3.0 * sigma
    lcl = mean - 3.0 * sigma
    ooc = (vals > ucl) | (vals < lcl)
    return ControlChartStats(
        mean=mean,
        mr_bar=mr_bar,
        sigma=sigma,
        ucl=ucl,
        lcl=lcl,
        out_of_control_mask=ooc,
    )
