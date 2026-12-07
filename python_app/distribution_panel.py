"""
JMP-Style Multi-Column Distribution Panel (PySide6 + Matplotlib).

Renders interactive histograms alongside quantiles and summary statistics.
Clicking any histogram bar selects matching rows across all linked views.
"""

from __future__ import annotations

from typing import Set

import numpy as np
import pandas as pd
from matplotlib.backends.backend_qtagg import FigureCanvasQTAgg
from matplotlib.figure import Figure
from PySide6.QtCore import Signal
from PySide6.QtWidgets import (
    QFrame,
    QHBoxLayout,
    QLabel,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)

from stats_engine import compute_summary_stats


class DistributionPanel(QWidget):
    selection_changed = Signal(object)

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.df: pd.DataFrame = pd.DataFrame()
        self.filter_mask: np.ndarray = np.array([], dtype=bool)
        self.selected_indices: Set[int] = set()

        outer = QVBoxLayout(self)
        outer.setContentsMargins(10, 10, 10, 10)

        scroll = QScrollArea()
        scroll.setWidgetResizable(True)
        scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.container = QWidget()
        self.grid = QHBoxLayout(self.container)
        self.grid.setSpacing(12)
        scroll.setWidget(self.container)
        outer.addWidget(scroll)

    def set_data(self, df: pd.DataFrame) -> None:
        self.df = df
        self.filter_mask = np.ones(len(df), dtype=bool)
        self.selected_indices.clear()
        self.redraw()

    def set_filter_mask(self, mask: np.ndarray) -> None:
        self.filter_mask = mask
        self.redraw()

    def set_selected_indices(self, selected: Set[int]) -> None:
        self.selected_indices = set(selected)
        self.redraw()

    def redraw(self) -> None:
        while self.grid.count():
            item = self.grid.takeAt(0)
            if item.widget():
                item.widget().deleteLater()

        if self.df.empty:
            return

        sub = self.df[self.filter_mask] if len(self.filter_mask) == len(self.df) else self.df
        numeric_cols = [c for c in sub.columns if pd.api.types.is_numeric_dtype(sub[c])]

        for col in numeric_cols[:8]:
            card = QFrame()
            card.setFixedWidth(280)
            card.setStyleSheet(
                "QFrame { background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 6px; }"
            )
            vbox = QVBoxLayout(card)
            vbox.setContentsMargins(10, 10, 10, 10)
            vbox.setSpacing(6)

            title = QLabel(col)
            title.setStyleSheet("font-weight: 600; font-size: 13px; border: none;")
            vbox.addWidget(title)

            fig = Figure(figsize=(2.6, 2.2), dpi=100, facecolor="#FFFFFF")
            canvas = FigureCanvasQTAgg(fig)
            ax = fig.add_subplot(111)
            vals = pd.to_numeric(sub[col], errors="coerce").dropna()

            if len(vals) > 0:
                counts, edges, patches = ax.hist(
                    vals, bins=12, color="#CBD5E1", edgecolor="#FFFFFF", picker=True
                )
                if self.selected_indices:
                    sel_vals = vals.loc[vals.index.intersection(self.selected_indices)]
                    if len(sel_vals) > 0:
                        ax.hist(sel_vals, bins=edges, color="#1D4ED8", edgecolor="#FFFFFF")

                def _make_picker(col_name: str, bin_edges: np.ndarray, bar_patches):
                    def on_pick(event):
                        artist = event.artist
                        if artist in bar_patches:
                            idx = list(bar_patches).index(artist)
                            lo, hi = bin_edges[idx], bin_edges[idx + 1]
                            s = pd.to_numeric(sub[col_name], errors="coerce")
                            picked = set(sub.index[(s >= lo) & (s <= hi)].tolist())
                            self.selected_indices = picked
                            self.selection_changed.emit(picked)
                            self.redraw()

                    return on_pick

                canvas.mpl_connect("pick_event", _make_picker(col, edges, patches))

            ax.tick_params(labelsize=8)
            fig.tight_layout()
            vbox.addWidget(canvas)

            st = compute_summary_stats(sub[col])
            if st:
                summary_text = (
                    f"N:        {st.n}\n"
                    f"Mean:     {st.mean:.4f}\n"
                    f"Std Dev:  {st.std_dev:.4f}\n"
                    f"Median:   {st.median:.4f}\n"
                    f"Q1 / Q3:  {st.q1:.3f} / {st.q3:.3f}\n"
                    f"95% CI:   [{st.ci95_low:.3f}, {st.ci95_high:.3f}]"
                )
                stats_lbl = QLabel(summary_text)
                stats_lbl.setStyleSheet(
                    "font-family: 'JetBrains Mono', monospace; font-size: 11px; color: #334155; border: none;"
                )
                vbox.addWidget(stats_lbl)

            self.grid.addWidget(card)

        self.grid.addStretch()
