"""
Interactive JMP-Style Graph Builder Widget (PySide6 + Matplotlib).

Features:
- Drag-box RectangleSelector for live linked brushing across all windows
- Chart modes: Scatter + Fit, Grouped Box Plot, 2D Density Heatmap, I-MR Control Chart
- OLS Linear / Quadratic regression with 95% confidence band & live fit summary
"""

from __future__ import annotations

from typing import Optional, Set

import numpy as np
import pandas as pd
from matplotlib.backends.backend_qtagg import FigureCanvasQTAgg, NavigationToolbar2QT
from matplotlib.figure import Figure
from matplotlib.widgets import RectangleSelector
from PySide6.QtCore import Signal
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QVBoxLayout,
    QWidget,
)

from stats_engine import (
    compute_imr_control_limits,
    compute_linear_fit,
    compute_quadratic_fit,
)

SERIES_COLORS = [
    "#1D4ED8",
    "#0D9488",
    "#D97706",
    "#DC2626",
    "#6366F1",
    "#059669",
    "#9333EA",
    "#475569",
]


class GraphBuilderWidget(QWidget):
    selection_changed = Signal(object)  # emits Set[int] of selected df index positions

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.df: pd.DataFrame = pd.DataFrame()
        self.filter_mask: np.ndarray = np.array([], dtype=bool)
        self.selected_indices: Set[int] = set()
        self.selector: Optional[RectangleSelector] = None

        layout = QVBoxLayout(self)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(8)

        # Role controls bar
        controls = QHBoxLayout()
        self.chart_type = QComboBox()
        self.chart_type.addItems(
            ["Scatter + Fit", "Box Plot", "2D Density Heatmap", "I-MR Control Chart"]
        )
        self.x_combo = QComboBox()
        self.y_combo = QComboBox()
        self.color_combo = QComboBox()
        self.fit_combo = QComboBox()
        self.fit_combo.addItems(["Linear Fit", "Quadratic Fit", "No Fit"])
        self.ci_check = QCheckBox("95% CI Band")
        self.ci_check.setChecked(True)
        clear_sel = QPushButton("Clear Selection")
        clear_sel.clicked.connect(self._clear_selection)

        for label_text, widget in [
            ("Plot", self.chart_type),
            ("X", self.x_combo),
            ("Y", self.y_combo),
            ("Color", self.color_combo),
            ("Fit", self.fit_combo),
        ]:
            controls.addWidget(QLabel(label_text))
            controls.addWidget(widget)
            widget.currentIndexChanged.connect(self.redraw)

        self.ci_check.stateChanged.connect(self.redraw)
        controls.addWidget(self.ci_check)
        controls.addWidget(clear_sel)
        controls.addStretch()
        layout.addLayout(controls)

        # Matplotlib canvas
        self.figure = Figure(figsize=(8, 5), dpi=100, facecolor="#FFFFFF")
        self.canvas = FigureCanvasQTAgg(self.figure)
        self.toolbar = NavigationToolbar2QT(self.canvas, self)
        layout.addWidget(self.toolbar)
        layout.addWidget(self.canvas, stretch=1)

        # Fit diagnostic strip
        self.stats_readout = QLabel("Drag across scatter points to brush linked observations.")
        self.stats_readout.setStyleSheet(
            "font-family: 'JetBrains Mono', monospace; font-size: 12px; color: #334155; padding: 6px; background: #F8FAFC; border: 1px solid #E2E8F0;"
        )
        layout.addWidget(self.stats_readout)

    def set_data(self, df: pd.DataFrame) -> None:
        self.df = df
        self.filter_mask = np.ones(len(df), dtype=bool)
        self.selected_indices.clear()

        cols = list(df.columns)
        numeric = [c for c in cols if pd.api.types.is_numeric_dtype(df[c])]
        categorical = [c for c in cols if c not in numeric]

        for combo in (self.x_combo, self.y_combo, self.color_combo):
            combo.blockSignals(True)
            combo.clear()

        self.x_combo.addItems(cols)
        self.y_combo.addItems(numeric or cols)
        self.color_combo.addItem("(None)")
        self.color_combo.addItems(cols)

        if len(numeric) >= 2:
            self.x_combo.setCurrentText(numeric[-2])
            self.y_combo.setCurrentText(numeric[-1])
        if categorical:
            self.color_combo.setCurrentText(categorical[0])

        for combo in (self.x_combo, self.y_combo, self.color_combo):
            combo.blockSignals(False)

        self.redraw()

    def set_filter_mask(self, mask: np.ndarray) -> None:
        self.filter_mask = mask
        self.redraw()

    def set_selected_indices(self, selected: Set[int]) -> None:
        self.selected_indices = set(selected)
        self.redraw()

    def _clear_selection(self) -> None:
        self.selected_indices.clear()
        self.selection_changed.emit(set())
        self.redraw()

    def _on_brush(self, eclick, erelease) -> None:
        if self.df.empty or self.chart_type.currentText() != "Scatter + Fit":
            return
        x_col = self.x_combo.currentText()
        y_col = self.y_combo.currentText()
        x0, x1 = sorted([eclick.xdata, erelease.xdata])
        y0, y1 = sorted([eclick.ydata, erelease.ydata])

        sub = self.df[self.filter_mask]
        xv = pd.to_numeric(sub[x_col], errors="coerce")
        yv = pd.to_numeric(sub[y_col], errors="coerce")
        hit = (xv >= x0) & (xv <= x1) & (yv >= y0) & (yv <= y1)
        picked = set(sub.index[hit].tolist())
        self.selected_indices = picked
        self.selection_changed.emit(picked)
        self.redraw()

    def redraw(self) -> None:
        self.figure.clear()
        if self.df.empty:
            self.canvas.draw_idle()
            return

        sub = self.df[self.filter_mask] if len(self.filter_mask) == len(self.df) else self.df
        ax = self.figure.add_subplot(111)
        ax.set_facecolor("#FFFFFF")
        ax.grid(True, linestyle="--", alpha=0.35, color="#CBD5E1")

        mode = self.chart_type.currentText()
        x_col = self.x_combo.currentText()
        y_col = self.y_combo.currentText()
        c_col = self.color_combo.currentText()

        if mode == "Scatter + Fit":
            self._draw_scatter(ax, sub, x_col, y_col, c_col)
        elif mode == "Box Plot":
            self._draw_boxplot(ax, sub, x_col, y_col)
        elif mode == "2D Density Heatmap":
            self._draw_heatmap(ax, sub, x_col, y_col)
        else:
            self._draw_control_chart(ax, sub, y_col)

        self.figure.tight_layout()
        self.canvas.draw_idle()

    def _draw_scatter(self, ax, sub: pd.DataFrame, x_col: str, y_col: str, c_col: str) -> None:
        xv = pd.to_numeric(sub[x_col], errors="coerce")
        yv = pd.to_numeric(sub[y_col], errors="coerce")
        has_selection = len(self.selected_indices) > 0

        if c_col != "(None)" and c_col in sub.columns:
            groups = sub[c_col].fillna("(Missing)").astype(str).unique()
            for idx, grp in enumerate(groups[:8]):
                mask = sub[c_col].fillna("(Missing)").astype(str) == grp
                grp_idx = sub.index[mask]
                color = SERIES_COLORS[idx % len(SERIES_COLORS)]
                alphas = [
                    0.95 if (not has_selection or i in self.selected_indices) else 0.16
                    for i in grp_idx
                ]
                ax.scatter(
                    xv.loc[grp_idx],
                    yv.loc[grp_idx],
                    label=str(grp),
                    c=color,
                    alpha=alphas,
                    s=36,
                    edgecolors="#FFFFFF",
                    linewidths=0.4,
                )
            ax.legend(frameon=False, fontsize=9)
        else:
            alphas = [
                0.9 if (not has_selection or i in self.selected_indices) else 0.16
                for i in sub.index
            ]
            ax.scatter(xv, yv, c="#1D4ED8", alpha=alphas, s=36, edgecolors="#FFFFFF", linewidths=0.4)

        fit_mode = self.fit_combo.currentText()
        if fit_mode == "Linear Fit":
            reg = compute_linear_fit(xv, yv)
            if reg:
                ax.plot(reg.x_grid, reg.y_fit, color="#DC2626", linewidth=2.0, label="OLS Fit")
                if self.ci_check.isChecked():
                    ax.fill_between(reg.x_grid, reg.ci_low, reg.ci_high, color="#DC2626", alpha=0.14)
                self.stats_readout.setText(
                    f"OLS Fit: {y_col} = {reg.intercept:.3f} + {reg.slope:.4f}*{x_col}  |  "
                    f"R² = {reg.r_squared:.4f}  |  RMSE = {reg.rmse:.3f}  |  p = {reg.p_value:.4g}  |  "
                    f"Selected: {len(self.selected_indices)} / {len(sub)}"
                )
        elif fit_mode == "Quadratic Fit":
            quad = compute_quadratic_fit(xv, yv)
            if quad:
                xg, yg, r2, coeffs = quad
                ax.plot(xg, yg, color="#0D9488", linewidth=2.0, label="Quadratic Fit")
                self.stats_readout.setText(
                    f"Quadratic Fit: R² = {r2:.4f}  |  a={coeffs[0]:.4g}, b={coeffs[1]:.4g}, c={coeffs[2]:.4g}  |  "
                    f"Selected: {len(self.selected_indices)} / {len(sub)}"
                )
        else:
            self.stats_readout.setText(
                f"Active rows: {len(sub)}  |  Selected: {len(self.selected_indices)}"
            )

        ax.set_xlabel(x_col)
        ax.set_ylabel(y_col)
        ax.set_title(f"{y_col} by {x_col}")

        self.selector = RectangleSelector(
            ax,
            self._on_brush,
            useblit=True,
            button=[1],
            minspanx=5,
            minspany=5,
            spancoords="pixels",
            interactive=False,
        )

    def _draw_boxplot(self, ax, sub: pd.DataFrame, x_col: str, y_col: str) -> None:
        groups = []
        labels = []
        for name, grp in sub.groupby(sub[x_col].fillna("(Missing)").astype(str)):
            vals = pd.to_numeric(grp[y_col], errors="coerce").dropna().to_numpy()
            if len(vals) > 0:
                groups.append(vals)
                labels.append(str(name))
        if groups:
            ax.boxplot(groups[:12], labels=labels[:12], patch_artist=True)
        ax.set_xlabel(x_col)
        ax.set_ylabel(y_col)
        ax.set_title(f"Distribution of {y_col} grouped by {x_col}")
        self.stats_readout.setText(f"Grouped Box Plot across {len(groups)} categories ({len(sub)} rows).")

    def _draw_heatmap(self, ax, sub: pd.DataFrame, x_col: str, y_col: str) -> None:
        clean = pd.DataFrame(
            {"x": pd.to_numeric(sub[x_col], errors="coerce"), "y": pd.to_numeric(sub[y_col], errors="coerce")}
        ).dropna()
        if len(clean) > 0:
            h = ax.hist2d(clean["x"], clean["y"], bins=18, cmap="Blues")
            self.figure.colorbar(h[3], ax=ax, label="Count")
        ax.set_xlabel(x_col)
        ax.set_ylabel(y_col)
        ax.set_title(f"2D Density Heatmap: {y_col} vs {x_col}")
        self.stats_readout.setText(f"2D Density Heatmap ({len(clean)} paired observations).")

    def _draw_control_chart(self, ax, sub: pd.DataFrame, y_col: str) -> None:
        vals = pd.to_numeric(sub[y_col], errors="coerce").dropna().to_numpy()
        ctrl = compute_imr_control_limits(sub[y_col])
        if ctrl is None:
            return
        idx = np.arange(1, len(vals) + 1)
        ax.plot(idx, vals, marker="o", markersize=4, linewidth=1.2, color="#1D4ED8")
        ax.axhline(ctrl.mean, color="#0D9488", linestyle="-", linewidth=1.5, label=f"Mean ({ctrl.mean:.2f})")
        ax.axhline(ctrl.ucl, color="#DC2626", linestyle="--", linewidth=1.3, label=f"UCL ({ctrl.ucl:.2f})")
        ax.axhline(ctrl.lcl, color="#DC2626", linestyle="--", linewidth=1.3, label=f"LCL ({ctrl.lcl:.2f})")
        if np.any(ctrl.out_of_control_mask):
            ax.scatter(
                idx[ctrl.out_of_control_mask],
                vals[ctrl.out_of_control_mask],
                color="#DC2626",
                s=64,
                zorder=5,
                label="Out of Control",
            )
        ax.legend(frameon=False, fontsize=9)
        ax.set_xlabel("Observation Sequence")
        ax.set_ylabel(y_col)
        ax.set_title(f"Individual Control Chart (I-MR) — {y_col}")
        self.stats_readout.setText(
            f"Mean={ctrl.mean:.3f}  |  UCL={ctrl.ucl:.3f}  |  LCL={ctrl.lcl:.3f}  |  "
            f"Out-of-control points: {int(ctrl.out_of_control_mask.sum())}"
        )
