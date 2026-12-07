export type ModelingType = 'continuous' | 'nominal' | 'ordinal';

export interface ColumnSpec {
  name: string;
  modelingType: ModelingType;
  unit?: string;
  nullCount: number;
  uniqueCount: number;
}

export type DataRow = Record<string, string | number | null>;

export interface Dataset {
  id: string;
  name: string;
  sourceLabel: string;
  sourceType: 'sample' | 'postgres' | 'azure_blob' | 'upload';
  description: string;
  columns: ColumnSpec[];
  rows: DataRow[];
}

export interface NumericRangeFilter {
  type: 'numeric';
  min: number;
  max: number;
}

export interface CategoricalFilter {
  type: 'categorical';
  selected: string[];
}

export type ColumnFilter = NumericRangeFilter | CategoricalFilter;

export type FilterMap = Record<string, ColumnFilter>;

export type ChartKind =
  | 'scatter'
  | 'boxplot'
  | 'heatmap'
  | 'control'
  | 'parallel';

export type FitMode = 'none' | 'linear' | 'quadratic';

export interface GraphConfig {
  chartKind: ChartKind;
  xColumn: string;
  yColumn: string;
  colorColumn: string;
  sizeColumn: string;
  fitMode: FitMode;
  showConfidenceBand: boolean;
  showOutliers: boolean;
}

export interface PythonSourceFile {
  filename: string;
  path: string;
  language: string;
  summary: string;
  content: string;
  lines: number;
}

export interface PostgresTableInfo {
  schema: string;
  name: string;
  estimatedRows: number;
}

export interface AzureBlobInfo {
  name: string;
  sizeBytes: number;
  lastModified: string;
  contentType: string;
}
