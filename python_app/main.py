"""
StatForge Studio — Python Desktop GUI Entrypoint (PySide6).

Launch with:
    python main.py
"""

from __future__ import annotations

import sys
from typing import Optional, Set

import numpy as np
import pandas as pd
from dotenv import load_dotenv
from PySide6.QtCore import Qt
from PySide6.QtWidgets import (
    QApplication,
    QCheckBox,
    QComboBox,
    QDialog,
    QDialogButtonBox,
    QFileDialog,
    QFormLayout,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QListWidget,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QSpinBox,
    QSplitter,
    QTableWidget,
    QTableWidgetItem,
    QTabWidget,
    QVBoxLayout,
    QWidget,
)

from data_filter import LocalDataFilterPanel
from db_connectors import AzureBlobConnector, PostgresConfig, PostgresConnector
from distribution_panel import DistributionPanel
from graph_builder import GraphBuilderWidget
from stats_engine import compute_correlation_matrix


class ConnectionDialog(QDialog):
    """Modal dialog for connecting to Azure PostgreSQL or Azure Blob Storage."""

    def __init__(self, parent: QWidget | None = None) -> None:
        super().__init__(parent)
        self.setWindowTitle("Connect Data Source — PostgreSQL / Azure Blob Storage")
        self.resize(560, 440)
        self.loaded_df: Optional[pd.DataFrame] = None
        self.loaded_label: str = ""

        layout = QVBoxLayout(self)
        tabs = QTabWidget()

        # Tab 1: Azure Database for PostgreSQL
        pg_tab = QWidget()
        pg_layout = QVBoxLayout(pg_tab)
        defaults = PostgresConfig.from_env()
        form = QFormLayout()
        self.pg_host = QLineEdit(defaults.host)
        self.pg_host.setPlaceholderText("myserver.postgres.database.azure.com")
        self.pg_port = QSpinBox()
        self.pg_port.setRange(1, 65535)
        self.pg_port.setValue(defaults.port)
        self.pg_db = QLineEdit(defaults.database)
        self.pg_user = QLineEdit(defaults.user)
        self.pg_pass = QLineEdit(defaults.password)
        self.pg_pass.setEchoMode(QLineEdit.EchoMode.Password)
        self.pg_ssl = QCheckBox("Require SSL (Azure PostgreSQL default)")
        self.pg_ssl.setChecked(True)
        form.addRow("Host:", self.pg_host)
        form.addRow("Port:", self.pg_port)
        form.addRow("Database:", self.pg_db)
        form.addRow("Username:", self.pg_user)
        form.addRow("Password:", self.pg_pass)
        form.addRow("", self.pg_ssl)
        pg_layout.addLayout(form)

        list_pg_btn = QPushButton("List PostgreSQL Tables")
        list_pg_btn.clicked.connect(self._list_pg_tables)
        pg_layout.addWidget(list_pg_btn)
        self.pg_tables = QListWidget()
        pg_layout.addWidget(self.pg_tables, stretch=1)
        load_pg_btn = QPushButton("Load Selected Table")
        load_pg_btn.clicked.connect(self._load_pg_table)
        pg_layout.addWidget(load_pg_btn)
        tabs.addTab(pg_tab, "Azure PostgreSQL")

        # Tab 2: Azure Blob Storage
        blob_tab = QWidget()
        blob_layout = QVBoxLayout(blob_tab)
        blob_form = QFormLayout()
        self.sas_input = QLineEdit()
        self.sas_input.setPlaceholderText("https://<account>.blob.core.windows.net/<container>?sv=...")
        self.prefix_input = QLineEdit()
        self.prefix_input.setPlaceholderText("Optional folder prefix (e.g. exports/)")
        blob_form.addRow("Container SAS URL:", self.sas_input)
        blob_form.addRow("Prefix:", self.prefix_input)
        blob_layout.addLayout(blob_form)

        list_blob_btn = QPushButton("List Blobs (CSV / Parquet / JSON / SQL Dump)")
        list_blob_btn.clicked.connect(self._list_blobs)
        blob_layout.addWidget(list_blob_btn)
        self.blob_list = QListWidget()
        blob_layout.addWidget(self.blob_list, stretch=1)
        load_blob_btn = QPushButton("Load Selected Blob")
        load_blob_btn.clicked.connect(self._load_blob)
        blob_layout.addWidget(load_blob_btn)
        tabs.addTab(blob_tab, "Azure Blob Storage")

        layout.addWidget(tabs)
        buttons = QDialogButtonBox(QDialogButtonBox.StandardButton.Close)
        buttons.rejected.connect(self.reject)
        layout.addWidget(buttons)

    def _pg_connector(self) -> PostgresConnector:
        return PostgresConnector(
            PostgresConfig(
                host=self.pg_host.text().strip(),
                port=self.pg_port.value(),
                database=self.pg_db.text().strip(),
                user=self.pg_user.text().strip(),
                password=self.pg_pass.text(),
                sslmode="require" if self.pg_ssl.isChecked() else "prefer",
            )
        )

    def _list_pg_tables(self) -> None:
        try:
            tables = self._pg_connector().list_tables()
            self.pg_tables.clear()
            for tbl in tables:
                self.pg_tables.addItem(f"{tbl.schema}.{tbl.name} (~{tbl.estimated_rows} rows)")
        except Exception as exc:
            QMessageBox.critical(self, "PostgreSQL Connection Error", str(exc))

    def _load_pg_table(self) -> None:
        item = self.pg_tables.currentItem()
        if not item:
            return
        full_name = item.text().split(" ")[0]
        schema, table = full_name.split(".", 1)
        try:
            self.loaded_df = self._pg_connector().load_table(schema, table)
            self.loaded_label = f"PostgreSQL · {full_name}"
            self.accept()
        except Exception as exc:
            QMessageBox.critical(self, "Query Error", str(exc))

    def _list_blobs(self) -> None:
        try:
            conn = AzureBlobConnector(container_sas_url=self.sas_input.text().strip())
            blobs = conn.list_blobs(prefix=self.prefix_input.text().strip())
            self.blob_list.clear()
            for blob in blobs:
                self.blob_list.addItem(blob.name)
        except Exception as exc:
            QMessageBox.critical(self, "Azure Blob Error", str(exc))

    def _load_blob(self) -> None:
        item = self.blob_list.currentItem()
        if not item:
            return
        blob_name = item.text()
        try:
            conn = AzureBlobConnector(container_sas_url=self.sas_input.text().strip())
            self.loaded_df = conn.load_blob_dataframe(blob_name)
            self.loaded_label = f"Azure Blob · {blob_name}"
            self.accept()
        except Exception as exc:
            QMessageBox.critical(self, "Blob Read Error", str(exc))


class StatForgeMainWindow(QMainWindow):
    def __init__(self) -> None:
        super().__init__()
        self.setWindowTitle("StatForge Studio — JMP-Style Statistical Workbench")
        self.resize(1380, 860)

        self.df = self._build_demo_dataframe()
        self.filter_mask = np.ones(len(self.df), dtype=bool)
        self.selected_indices: Set[int] = set()

        # Top toolbar strip
        root = QWidget()
        root_layout = QVBoxLayout(root)
        root_layout.setContentsMargins(0, 0, 0, 0)
        root_layout.setSpacing(0)

        topbar = QWidget()
        topbar.setStyleSheet("background: #FFFFFF; border-bottom: 1px solid #E2E8F0;")
        top_layout = QHBoxLayout(topbar)
        top_layout.setContentsMargins(16, 10, 16, 10)
        brand = QLabel("StatForge Studio")
        brand.setStyleSheet("font-size: 16px; font-weight: 700; color: #0F172A;")
        self.source_lbl = QLabel("Sample · Semiconductor Wafer Fabrication (240 rows)")
        self.source_lbl.setStyleSheet("font-size: 12px; color: #475569;")

        open_csv_btn = QPushButton("Open CSV / Parquet")
        open_csv_btn.clicked.connect(self._open_local_file)
        connect_btn = QPushButton("Connect PostgreSQL / Azure Blob")
        connect_btn.setStyleSheet(
            "background: #1D4ED8; color: white; font-weight: 600; padding: 6px 14px; border-radius: 6px;"
        )
        connect_btn.clicked.connect(self._open_connection_dialog)

        top_layout.addWidget(brand)
        top_layout.addSpacing(16)
        top_layout.addWidget(self.source_lbl)
        top_layout.addStretch()
        top_layout.addWidget(open_csv_btn)
        top_layout.addWidget(connect_btn)
        root_layout.addWidget(topbar)

        # Main workspace splitter (Local Data Filter + Linked Views Tabs)
        splitter = QSplitter(Qt.Orientation.Horizontal)

        self.filter_panel = LocalDataFilterPanel()
        self.filter_panel.setFixedWidth(290)
        self.filter_panel.filter_changed.connect(self._on_filter_changed)
        splitter.addWidget(self.filter_panel)

        self.tabs = QTabWidget()
        self.graph_builder = GraphBuilderWidget()
        self.graph_builder.selection_changed.connect(self._on_selection_changed)

        self.dist_panel = DistributionPanel()
        self.dist_panel.selection_changed.connect(self._on_selection_changed)

        self.corr_table = QTableWidget()
        self.data_table = QTableWidget()

        self.tabs.addTab(self.graph_builder, "Graph Builder")
        self.tabs.addTab(self.dist_panel, "Distributions")
        self.tabs.addTab(self.corr_table, "Multivariate Correlations")
        self.tabs.addTab(self.data_table, "Data Table")
        splitter.addWidget(self.tabs)
        splitter.setStretchFactor(1, 1)

        root_layout.addWidget(splitter, stretch=1)
        self.setCentralWidget(root)

        self._bind_dataframe(self.df, "Sample · Semiconductor Wafer Fabrication")

    def _build_demo_dataframe(self) -> pd.DataFrame:
        rng = np.random.default_rng(42)
        n = 240
        chambers = np.tile(["Chamber-A", "Chamber-B", "Chamber-C", "Chamber-D"], n // 4)
        temp = 350 + rng.normal(0, 16, n)
        pressure = 42 + rng.normal(0, 6, n)
        rf_power = 680 + rng.normal(0, 45, n)
        uniformity = np.clip(
            97.2 - 0.004 * (temp - 350) ** 2 - 0.025 * (pressure - 40) ** 2 + rng.normal(0, 1.0, n),
            80,
            99.6,
        )
        yield_pct = np.clip(19 + 0.78 * uniformity + rng.normal(0, 1.5, n), 60, 99.5)
        return pd.DataFrame(
            {
                "Wafer_ID": [f"W-{1001 + i}" for i in range(n)],
                "Chamber": chambers,
                "Temperature_C": np.round(temp, 1),
                "Pressure_mTorr": np.round(pressure, 1),
                "RF_Power_W": np.round(rf_power, 1),
                "Uniformity_Pct": np.round(uniformity, 2),
                "Yield_Pct": np.round(yield_pct, 2),
            }
        )

    def _bind_dataframe(self, df: pd.DataFrame, label: str) -> None:
        self.df = df.reset_index(drop=True)
        self.filter_mask = np.ones(len(self.df), dtype=bool)
        self.selected_indices.clear()
        self.source_lbl.setText(f"{label} ({len(self.df)} rows × {len(self.df.columns)} cols)")

        self.filter_panel.set_dataframe(self.df)
        self.graph_builder.set_data(self.df)
        self.dist_panel.set_data(self.df)
        self._refresh_correlation_table()
        self._refresh_data_table()

    def _on_filter_changed(self, mask: np.ndarray) -> None:
        self.filter_mask = mask
        self.graph_builder.set_filter_mask(mask)
        self.dist_panel.set_filter_mask(mask)
        self._refresh_correlation_table()
        self._refresh_data_table()

    def _on_selection_changed(self, selected: Set[int]) -> None:
        self.selected_indices = set(selected)
        self.graph_builder.set_selected_indices(self.selected_indices)
        self.dist_panel.set_selected_indices(self.selected_indices)
        self._refresh_data_table()

    def _refresh_correlation_table(self) -> None:
        sub = self.df[self.filter_mask] if len(self.filter_mask) == len(self.df) else self.df
        num_cols = [c for c in sub.columns if pd.api.types.is_numeric_dtype(sub[c])]
        corr = compute_correlation_matrix(sub, num_cols)
        self.corr_table.setRowCount(len(num_cols))
        self.corr_table.setColumnCount(len(num_cols))
        self.corr_table.setHorizontalHeaderLabels(num_cols)
        self.corr_table.setVerticalHeaderLabels(num_cols)
        for r, r_col in enumerate(num_cols):
            for c, c_col in enumerate(num_cols):
                val = corr.loc[r_col, c_col]
                item = QTableWidgetItem(f"{val:.3f}" if pd.notna(val) else "—")
                item.setTextAlignment(Qt.AlignmentFlag.AlignRight | Qt.AlignmentFlag.AlignVCenter)
                self.corr_table.setItem(r, c, item)

    def _refresh_data_table(self) -> None:
        sub = self.df[self.filter_mask] if len(self.filter_mask) == len(self.df) else self.df
        preview = sub.head(500)
        self.data_table.setRowCount(len(preview))
        self.data_table.setColumnCount(len(preview.columns))
        self.data_table.setHorizontalHeaderLabels(list(preview.columns))
        for r_idx, (df_idx, row) in enumerate(preview.iterrows()):
            is_sel = df_idx in self.selected_indices
            for c_idx, val in enumerate(row):
                item = QTableWidgetItem("" if pd.isna(val) else str(val))
                if is_sel:
                    item.setBackground(Qt.GlobalColor.cyan)
                self.data_table.setItem(r_idx, c_idx, item)

    def _open_connection_dialog(self) -> None:
        dlg = ConnectionDialog(self)
        if dlg.exec() == QDialog.DialogCode.Accepted and dlg.loaded_df is not None:
            self._bind_dataframe(dlg.loaded_df, dlg.loaded_label)

    def _open_local_file(self) -> None:
        path, _ = QFileDialog.getOpenFileName(
            self,
            "Open Dataset",
            "",
            "Tabular Files (*.csv *.parquet *.json *.sql)",
        )
        if not path:
            return
        try:
            if path.lower().endswith(".parquet"):
                df = pd.read_parquet(path)
            elif path.lower().endswith(".json"):
                df = pd.read_json(path)
            else:
                df = pd.read_csv(path)
            self._bind_dataframe(df, f"Local · {path.split('/')[-1]}")
        except Exception as exc:
            QMessageBox.critical(self, "File Load Error", str(exc))


def main() -> None:
    load_dotenv()
    app = QApplication(sys.argv)
    app.setStyle("Fusion")
    window = StatForgeMainWindow()
    window.show()
    sys.exit(app.exec())


if __name__ == "__main__":
    main()
