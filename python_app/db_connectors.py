"""
Database & Cloud Storage Connectors for StatForge Studio (Python Desktop GUI).

Supports:
1. Azure Database for PostgreSQL via psycopg3 (read-only transactions, safe identifier quoting).
2. Azure Blob Storage via azure-storage-blob (CSV, Parquet, JSON/NDJSON, and PostgreSQL .sql dumps).
"""

from __future__ import annotations

import io
import os
import re
from dataclasses import dataclass
from typing import List, Optional

import pandas as pd
import psycopg
from psycopg import sql
from azure.storage.blob import BlobServiceClient, ContainerClient


@dataclass
class PostgresConfig:
    host: str
    port: int = 5432
    database: str = "postgres"
    user: str = ""
    password: str = ""
    sslmode: str = "require"

    @classmethod
    def from_env(cls) -> "PostgresConfig":
        return cls(
            host=os.getenv("PGHOST", ""),
            port=int(os.getenv("PGPORT", "5432")),
            database=os.getenv("PGDATABASE", "postgres"),
            user=os.getenv("PGUSER", ""),
            password=os.getenv("PGPASSWORD", ""),
            sslmode=os.getenv("PGSSLMODE", "require"),
        )


@dataclass
class TableSummary:
    schema: str
    name: str
    estimated_rows: int


@dataclass
class BlobSummary:
    name: str
    size_bytes: int
    last_modified: str


class PostgresConnector:
    """Safe, read-only PostgreSQL connector for Azure Database for PostgreSQL."""

    def __init__(self, config: PostgresConfig) -> None:
        self.config = config

    def _connect(self) -> psycopg.Connection:
        return psycopg.connect(
            host=self.config.host,
            port=self.config.port,
            dbname=self.config.database,
            user=self.config.user,
            password=self.config.password,
            sslmode=self.config.sslmode,
            connect_timeout=10,
        )

    def list_tables(self) -> List[TableSummary]:
        query = """
            SELECT
                t.table_schema,
                t.table_name,
                COALESCE(c.reltuples::bigint, 0) AS estimated_rows
            FROM information_schema.tables t
            LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = t.table_schema
            LEFT JOIN pg_catalog.pg_class c
                ON c.relname = t.table_name AND c.relnamespace = n.oid
            WHERE t.table_type IN ('BASE TABLE', 'VIEW')
              AND t.table_schema NOT IN ('pg_catalog', 'information_schema')
            ORDER BY t.table_schema, t.table_name
            LIMIT 250
        """
        with self._connect() as conn:
            with conn.cursor() as cur:
                cur.execute(query)
                return [
                    TableSummary(schema=r[0], name=r[1], estimated_rows=max(0, int(r[2])))
                    for r in cur.fetchall()
                ]

    def load_table(self, schema: str, table: str, limit: int = 50_000) -> pd.DataFrame:
        safe_limit = max(1, min(int(limit), 250_000))
        with self._connect() as conn:
            conn.read_only = True
            with conn.cursor() as cur:
                # Verify table exists before quoting identifiers
                cur.execute(
                    """
                    SELECT table_schema, table_name
                    FROM information_schema.tables
                    WHERE table_schema = %s
                      AND table_name = %s
                      AND table_type IN ('BASE TABLE', 'VIEW')
                      AND table_schema NOT IN ('pg_catalog', 'information_schema')
                    LIMIT 1
                    """,
                    (schema, table),
                )
                row = cur.fetchone()
                if not row:
                    raise ValueError(f"Table {schema}.{table} was not found.")

                verified_schema, verified_table = row
                cur.execute("SET LOCAL statement_timeout = '15000'")
                stmt = sql.SQL("SELECT * FROM {}.{} LIMIT %s").format(
                    sql.Identifier(verified_schema),
                    sql.Identifier(verified_table),
                )
                cur.execute(stmt, (safe_limit,))
                colnames = [desc.name for desc in cur.description]
                records = cur.fetchall()
                return pd.DataFrame(records, columns=colnames)


class AzureBlobConnector:
    """Connects to Azure Blob Storage via Container SAS URL or Connection String."""

    def __init__(
        self,
        container_sas_url: Optional[str] = None,
        connection_string: Optional[str] = None,
        container_name: Optional[str] = None,
    ) -> None:
        if container_sas_url:
            self.container_client = ContainerClient.from_container_url(container_sas_url.strip())
        elif connection_string and container_name:
            service = BlobServiceClient.from_connection_string(connection_string.strip())
            self.container_client = service.get_container_client(container_name.strip())
        else:
            raise ValueError(
                "Provide either container_sas_url or (connection_string + container_name)."
            )

    def list_blobs(self, prefix: str = "") -> List[BlobSummary]:
        results: List[BlobSummary] = []
        for blob in self.container_client.list_blobs(name_starts_with=prefix or None):
            results.append(
                BlobSummary(
                    name=blob.name,
                    size_bytes=int(blob.size or 0),
                    last_modified=blob.last_modified.isoformat() if blob.last_modified else "",
                )
            )
        return results

    def load_blob_dataframe(self, blob_name: str) -> pd.DataFrame:
        downloader = self.container_client.download_blob(blob_name)
        raw_bytes = downloader.readall()
        lower = blob_name.lower()

        if lower.endswith(".parquet") or lower.endswith(".pq"):
            return pd.read_parquet(io.BytesIO(raw_bytes))
        if lower.endswith(".csv"):
            return pd.read_csv(io.BytesIO(raw_bytes))
        if lower.endswith(".json"):
            return pd.read_json(io.BytesIO(raw_bytes))
        if lower.endswith(".ndjson") or lower.endswith(".jsonl"):
            return pd.read_json(io.BytesIO(raw_bytes), lines=True)
        if lower.endswith(".sql"):
            return parse_postgres_sql_dump(raw_bytes.decode("utf-8", errors="replace"))

        # Default fallback to CSV
        return pd.read_csv(io.BytesIO(raw_bytes))


def parse_postgres_sql_dump(sql_text: str) -> pd.DataFrame:
    """Parses PostgreSQL pg_dump COPY ... FROM stdin or INSERT INTO statements."""
    copy_match = re.search(
        r"COPY\s+[^\s(]+\s*\(([^)]+)\)\s+FROM\s+stdin;\s*\r?\n(.*?)\r?\n\\\.",
        sql_text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if copy_match:
        headers = [h.strip().strip('"') for h in copy_match.group(1).split(",")]
        body = copy_match.group(2)
        return pd.read_csv(
            io.StringIO(body),
            sep="\t",
            names=headers,
            na_values=["\\N"],
        )

    insert_pattern = re.compile(
        r"INSERT\s+INTO\s+[^\s(]+\s*\(([^)]+)\)\s+VALUES\s*\(([^;]+)\);",
        flags=re.IGNORECASE,
    )
    rows = []
    headers: List[str] = []
    for match in insert_pattern.finditer(sql_text):
        if not headers:
            headers = [h.strip().strip('"') for h in match.group(1).split(",")]
        vals = [v.strip().strip("'") for v in match.group(2).split(",")]
        rows.append(vals)

    if not rows:
        raise ValueError("No COPY or INSERT INTO data blocks found in the SQL dump.")

    df = pd.DataFrame(rows, columns=headers)
    for col in df.columns:
        df[col] = pd.to_numeric(df[col], errors="ignore")
    return df
