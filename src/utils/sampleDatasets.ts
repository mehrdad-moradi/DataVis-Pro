import type { DataRow, Dataset } from '../types/dataset';
import { inferColumns } from './parsers';

function createRng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function round(val: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

function buildSemiconductorDataset(): Dataset {
  const rand = createRng(4207);
  const chambers = ['Chamber-A', 'Chamber-B', 'Chamber-C', 'Chamber-D'];
  const recipes = ['Oxide-HiRate', 'Oxide-Precision', 'Nitride-Balanced'];
  const rows: DataRow[] = [];

  for (let i = 0; i < 240; i++) {
    const chamber = chambers[i % chambers.length];
    const recipe = recipes[Math.floor(i / 20) % recipes.length];
    const chamberOffset =
      chamber === 'Chamber-A' ? 2.4 : chamber === 'Chamber-B' ? 0.6 : chamber === 'Chamber-C' ? -1.8 : -0.5;
    const recipeTempShift =
      recipe === 'Oxide-HiRate' ? 14 : recipe === 'Oxide-Precision' ? -10 : 2;

    const temperature = round(345 + recipeTempShift + gaussian(rand) * 18, 1);
    const pressure = round(42 + (chamber === 'Chamber-C' ? 5.5 : 0) + gaussian(rand) * 6.5, 1);
    const rfPower = round(680 + (recipe === 'Oxide-HiRate' ? 90 : recipe === 'Oxide-Precision' ? -55 : 15) + gaussian(rand) * 48, 1);

    // Physical response surface: Etch rate grows with RF power and temp, slight damping at high pressure
    const etchRate = round(
      88 + 0.19 * (rfPower - 650) + 0.52 * (temperature - 340) - 0.65 * (pressure - 42) + chamberOffset * 2.1 + gaussian(rand) * 5.2,
      2
    );

    // Uniformity peaks near optimal temperature (350 C) and pressure (40 mTorr)
    const tempPenalty = 0.0045 * (temperature - 350) ** 2;
    const pressurePenalty = 0.028 * (pressure - 40) ** 2;
    const uniformity = round(
      Math.max(82, Math.min(99.6, 97.4 - tempPenalty - pressurePenalty + chamberOffset * 0.45 + gaussian(rand) * 0.95)),
      2
    );

    // Yield strongly coupled to uniformity and moderately to etch rate stability
    let yieldPct =
      18 +
      0.79 * uniformity -
      0.015 * Math.abs(etchRate - 102) ** 1.2 +
      chamberOffset * 0.75 +
      gaussian(rand) * 1.6;

    // Inject 5 realistic process drift / excursion points for control chart & outlier brushing
    if (i === 47 || i === 112 || i === 168 || i === 203 || i === 229) {
      yieldPct -= 9.8 + rand() * 4.5;
    }

    const defectDensity = round(
      Math.max(0.08, (100 - yieldPct) * 0.042 + gaussian(rand) * 0.09),
      3
    );

    rows.push({
      Wafer_ID: `W-${String(1001 + i)}`,
      Chamber: chamber,
      Process_Recipe: recipe,
      Temperature_C: temperature,
      Pressure_mTorr: pressure,
      RF_Power_W: rfPower,
      Etch_Rate_nm_min: etchRate,
      Uniformity_Pct: uniformity,
      Defect_Density_cm2: defectDensity,
      Yield_Pct: round(Math.max(58, Math.min(99.4, yieldPct)), 2),
    });
  }

  return {
    id: 'wafer_fab_yield',
    name: 'Semiconductor Wafer Fabrication',
    sourceLabel: 'Sample Dataset · fab_yield_telemetry',
    sourceType: 'sample',
    description:
      '240 plasma-etch wafer lots across 4 chambers and 3 recipes with physical response curvature and process excursions.',
    columns: inferColumns(rows),
    rows,
  };
}

function buildBioreactorDataset(): Dataset {
  const rand = createRng(9123);
  const strains = ['CHO-K1', 'CHO-S', 'HEK-293'];
  const medias = ['ChemDef-A', 'ChemDef-B'];
  const rows: DataRow[] = [];

  for (let i = 0; i < 180; i++) {
    const strain = strains[i % strains.length];
    const media = medias[Math.floor(i / 15) % medias.length];
    const elapsedHr = round(12 + ((i * 7) % 168) + rand() * 3, 1);
    const tempC = round(36.8 + (strain === 'HEK-293' ? -0.4 : 0.2) + gaussian(rand) * 0.55, 2);
    const pH = round(7.05 + gaussian(rand) * 0.14, 3);
    const dissolvedO2 = round(Math.max(18, Math.min(68, 42 - elapsedHr * 0.08 + gaussian(rand) * 5.2)), 1);

    const growthFactor = strain === 'CHO-K1' ? 1.18 : strain === 'CHO-S' ? 1.04 : 0.89;
    const mediaBoost = media === 'ChemDef-A' ? 1.09 : 0.96;
    const logistic = 1 / (1 + Math.exp(-(elapsedHr - 74) / 22));

    const biomass = round(
      Math.max(0.5, 18.5 * growthFactor * mediaBoost * logistic + gaussian(rand) * 1.25),
      2
    );
    const phPenalty = 140 * (pH - 7.08) ** 2;
    const titer = round(
      Math.max(
        40,
        245 * biomass * (0.85 + 0.004 * dissolvedO2) - phPenalty * 3.8 + gaussian(rand) * 195
      ),
      1
    );

    rows.push({
      Batch_ID: `BIO-${String(301 + i)}`,
      Strain: strain,
      Feed_Media: media,
      Elapsed_Hr: elapsedHr,
      Temp_C: tempC,
      pH_Level: pH,
      Dissolved_O2_Pct: dissolvedO2,
      Biomass_g_L: biomass,
      Titer_mg_L: titer,
    });
  }

  return {
    id: 'bioreactor_batches',
    name: 'Bioreactor Fermentation Kinetics',
    sourceLabel: 'Sample Dataset · bioreactor_kinetics',
    sourceType: 'sample',
    description:
      '180 upstream cell culture measurements tracking pH, dissolved oxygen, biomass growth, and monoclonal antibody titer.',
    columns: inferColumns(rows),
    rows,
  };
}

function buildTurbineDataset(): Dataset {
  const rand = createRng(7711);
  const units = ['GT-01', 'GT-02', 'GT-03'];
  const regimes = ['Base Load', 'Peak Load', 'Part Load'];
  const rows: DataRow[] = [];

  for (let i = 0; i < 210; i++) {
    const unit = units[i % units.length];
    const regime = regimes[Math.floor(i / 25) % regimes.length];
    const loadMult = regime === 'Peak Load' ? 1.12 : regime === 'Base Load' ? 1.0 : 0.82;

    const ambientTemp = round(14 + gaussian(rand) * 9.5, 1);
    const compBar = round(16.2 * loadMult + gaussian(rand) * 0.85, 2);
    const exhaustTemp = round(
      515 + 14.5 * (compBar - 15) + 0.65 * ambientTemp + gaussian(rand) * 8.4,
      1
    );
    let vibration = round(
      Math.max(0.6, 1.85 + 0.14 * (compBar - 15) + (unit === 'GT-03' ? 0.55 : 0) + gaussian(rand) * 0.38),
      2
    );
    if (i === 64 || i === 139 || i === 187) {
      vibration = round(vibration + 2.4, 2);
    }

    const thermalEff = round(
      Math.max(
        28,
        Math.min(
          45,
          39.6 + 0.42 * (compBar - 15) - 0.11 * (ambientTemp - 15) - 0.72 * vibration + gaussian(rand) * 0.65
        )
      ),
      2
    );

    rows.push({
      Run_ID: `TRB-${String(501 + i)}`,
      Unit_Code: unit,
      Load_Regime: regime,
      Ambient_Temp_C: ambientTemp,
      Compressor_Bar: compBar,
      Exhaust_Temp_C: exhaustTemp,
      Vibration_mm_s: vibration,
      Thermal_Eff_Pct: thermalEff,
    });
  }

  return {
    id: 'turbine_telemetry',
    name: 'Gas Turbine Sensor Telemetry',
    sourceLabel: 'Sample Dataset · turbine_sensors',
    sourceType: 'sample',
    description:
      '210 combined-cycle gas turbine readings across 3 units with compressor pressure, vibration anomalies, and thermal efficiency.',
    columns: inferColumns(rows),
    rows,
  };
}

export const SAMPLE_DATASETS: Dataset[] = [
  buildSemiconductorDataset(),
  buildBioreactorDataset(),
  buildTurbineDataset(),
];
