"""
JMP-Style Local Data Filter Panel (PySide6).

Allows users to add numeric min/max range filters and categorical checklists
that dynamically update the active row mask across all linked visualizations.
"""

from __future__ import annotations

from typing import Dict, List, Set

import numpy as np
import pandas as pd
from PySide6.QtCore import Signal
from PySide6.QtWidgets import (
    QCheckBox,
    QComboBox,
    QDoubleSpinBox,
    QFrame,
    QHBoxLayout,
    QLabel,
    QPushButton,
    QScrollArea,
    QVBoxLayout,
    QWidget,
)


class LocalDataFilterPanel(QWidget):
    filter_changed = Signal(object)  # emits boolean numpy mask aligned to df.index

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.df: pd.DataFrame = pd.DataFrame()
        self._numeric_filters: Dict[str, tuple[QDoubleSpinBox, QDoubleSpinBox]] = {}
        self._cat_filters: Dict[str, List[QCheckBox]] = {}

        layout = QVBoxLayout(self)
        layout.setContentsMargins(10, 10, 10, 10)
        layout.setSpacing(8)

        header = QHBoxLayout()
        title = QLabel("Local Data Filter")
        title.setStyleSheet("font-weight: 600; font-size: 13px; color: #0F172A;")
        clear_btn = QPushButton("Reset")
        clear_btn.clicked.connect(self.reset_filters)
        header.addWidget(title)
        header.addStretch()
        header.addWidget(clear_btn)
        layout.addLayout(header)

        add_row = QHBoxLayout()
        self.column_picker = QComboBox()
        add_btn = QPushButton("Add")
        add_btn.clicked.connect(self._add_selected_column_filter)
        add_row.addWidget(self.column_picker, stretch=1)
        add_row.addWidget(add_btn)
        layout.addLayout(add_row)

        self.count_label = QLabel("0 / 0 rows active")
        self.count_label.setStyleSheet("font-size: 11px; color: #475569;")
        layout.addWidget(self.count_label)

        self.scroll = QScrollArea()
        self.scroll.setWidgetResizable(True)
        self.scroll.setFrameShape(QFrame.Shape.NoFrame)
        self.filters_container = QWidget()
        self.filters_layout = QVBoxLayout(self.filters_container)
        self.filters_layout.setContentsMargins(0, 0, 0, 0)
        self.filters_layout.setSpacing(10)
        self.filters_layout.addStretch()
        self.scroll.setWidget(self.filters_container)
        layout.addWidget(self.scroll, stretch=1)

    def set_dataframe(self, df: pd.DataFrame) -> None:
        self.df = df
        self.column_picker.clear()
        self.column_picker.addItems(list(df.columns))
        self.reset_filters()

    def reset_filters(self) -> None:
        self._numeric_filters.clear()
        self._cat_filters.clear()
        while self.filters_layout.count() > 1:
            item = self.filters_layout.takeAt(0)
            if item.widget():
                item.widget().deleteLater()
        self._emit_mask()

    def _add_selected_column_filter(self) -> None:
        col = self.column_picker.currentText()
        if not col or col not in self.df.columns:
            return
        if col in self._numeric_filters or col in self._cat_filters:
            return

        card = QFrame()
        card.setFrameShape(QFrame.Shape.StyledPanel)
        card.setStyleSheet("QFrame { border: 1px solid #E2E8F0; border-radius: 6px; padding: 6px; }")
        box = QVBoxLayout(card)
        box.setContentsMargins(6, 6, 6, 6)
        box.setSpacing(6)

        top = QHBoxLayout()
        lbl = QLabel(col)
        lbl.setStyleSheet("font-weight: 600; font-size: 12px;")
        rem = QPushButton("Remove")
        rem.clicked.connect(lambda: self._remove_filter(col, card))
        top.addWidget(lbl)
        top.addStretch()
        top.addWidget(rem)
        box.addLayout(top)

        series = self.df[col]
        if pd.api.types.is_numeric_dtype(series):
            clean = series.dropna()
            lo = float(clean.min()) if len(clean) else 0.0
            hi = float(clean.max()) if len(clean) else 1.0
            min_spin = QDoubleSpinBox()
            max_spin = QDoubleSpinBox()
            for spin in (min_spin, max_spin):
                spin.setRange(-1e12, 1e12)
                spin.setDecimals(3)
            min_spin.setValue(lo)
            max_spin.setValue(hi)
            min_spin.valueChanged.connect(self._emit_mask)
            max_spin.valueChanged.connect(self._emit_mask)
            row = QHBoxLayout()
            row.addWidget(QLabel("Min"))
            row.addWidget(min_spin)
            row.addWidget(QLabel("Max"))
            row.addWidget(max_spin)
            box.addLayout(row)
            self._numeric_filters[col] = (min_spin, max_spin)
        else:
            checks: List[QCheckBox] = []
            uniques = sorted(series.fillna("(Missing)").astype(str).unique().tolist())[:25]
            for val in uniques:
                cb = QCheckBox(val)
                cb.setChecked(True)
                cb.stateChanged.connect(self._emit_mask)
                box.addWidget(cb)
                checks.append(cb)
            self._cat_filters[col] = checks

        self.filters_layout.insertWidget(self.filters_layout.count() - 1, card)
        self._emit_mask()

    def _remove_filter(self, col: str, card: QWidget) -> None:
        self._numeric_filters.pop(col, None)
        self._cat_filters.pop(col, None)
        card.deleteLater()
        self._emit_mask()

    def _emit_mask(self) -> None:
        n = len(self.df)
        if n == 0:
            self.count_label.setText("0 / 0 rows active")
            self.filter_changed.emit(np.array([], dtype=bool))
            return

        mask = np.ones(n, dtype=bool)
        for col, (lo_spin, hi_spin) in self._numeric_filters.items():
            vals = pd.to_numeric(self.df[col], errors="coerce").to_numpy()
            mask &= (vals >= lo_spin.value()) & (vals <= hi_spin.value())

        for col, checks in self._cat_filters.items():
            allowed: Set[str] = {cb.text() for cb in checks if cb.isChecked()}
            vals = self.df[col].fillna("(Missing)").astype(str)
            mask &= vals.isin(allowed).to_numpy()

        self.count_label.setText(f"{int(mask.sum())} / {n} rows active")
        self.filter_changed.emit(mask)
