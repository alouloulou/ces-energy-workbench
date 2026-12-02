"""
CES Clean Energy Solutions — Building Physics & QA Automation Engine (v1.1)
Deterministic early-stage estimation model informed by Austrian OIB-RL 6 (2023)
and EN 12831-1 conventions.

IMPORTANT: This is an early-stage engineering estimation and QA screening tool,
NOT a certified OIB-RL 6 Energieausweis or EN 12831-1 design calculation.

Physics Summary:
  - Transmission heat loss:  H_T = A_wall*U_wall + A_win*U_win + 0.08*A_floor  [W/K]
  - Ventilation heat loss:   H_V = 0.34 * n * V * (1 - eta_WRG)  [W/K]
  - Peak heating load:       Phi_HL = (H_T + H_V) * (T_in - T_out_design)  [W]
  - Peak cooling load:       Phi_CL = Q_solar*f_stor + (Q_light+Q_equip+Q_occ)*f_div + Q_cond_cool  [W]
  - Annual heating demand:   Q_h = max(0, (H_T + H_V) * HDD * 24 / 1000 - Q_gains_usable)  [kWh/a]
                             (Winter solar gains use unshaded glazing g_value; summer external blinds retract in winter.)
  - Zone gross final energy: Q_zone = Q_h/eff + Q_cool_el + Q_light + Q_equip  [kWh/a]
  - Building net final energy: Q_net = sum(Q_zone) - Q_pv_self_consumed  [kWh/a]
"""

from __future__ import annotations

import csv
import io
import json
import math
import sys
from dataclasses import asdict, dataclass, field
from typing import Any, Dict, List, Optional, Tuple


DISCLAIMER_TEXT = (
    "Illustrative sample and early-stage engineering estimate. "
    "Not a certified OIB-RL 6 Energieausweis or EN 12831-1 design calculation."
)

# ---------------------------------------------------------------------------
# Vienna Climate, Reference & Early-Stage Model Assumptions
# ---------------------------------------------------------------------------
VIENNA_CLIMATE = {
    "location": "Vienna (Wien), Austria",
    "design_outdoor_temp_c": -11.0,       # EN 12831-1 Vienna reference winter design temp
    "indoor_heating_temp_c": 20.0,        # Standard office indoor setpoint
    "summer_outdoor_temp_c": 33.0,        # Peak summer outdoor design temp
    "indoor_cooling_temp_c": 25.0,        # Summer comfort setpoint
    "heating_degree_days_kd": 3300.0,     # Vienna HDD (20/12)
    "cooling_full_load_hours": 420.0,     # Equivalent full-load cooling hours/yr (offices)
    "operating_hours_per_year": 2500.0,   # Office operating hours (10h x 250d)
    "solar_storage_factor": 0.80,         # VDI 2078 / ÖNORM H 6040 medium-mass solar attenuation
    "internal_diversity_factor": 0.85,    # Non-simultaneous office lighting/equip/occupancy peak factor
    "pv_yield_kwh_per_kwp": 1050.0,       # Vienna rooftop PV yield estimate
    "pv_kwp_per_m2": 0.20,                # ~200 Wp/m² modern module efficiency
    "pv_self_consumption_ratio": 0.75,    # Estimated daytime office PV self-consumption share
    "pv_max_demand_coverage": 0.85,       # Max fraction of annual electricity offset without seasonal storage
    "electricity_ef_kg_per_kwh": 0.227,   # OIB-RL 6 (2023) Austrian electricity mix CO2 factor
    "electricity_price_eur_kwh": 0.24,    # Assumed commercial electricity tariff (EUR/kWh)
}

HEATING_SYSTEMS = {
    "gas_boiler": {
        "label": "Natural Gas Condensing Boiler",
        "efficiency": 0.92,
        "is_electric": False,
        "ef_kg_per_kwh": 0.247,   # OIB-RL 6 (2023) natural gas
        "price_eur_kwh": 0.11,
    },
    "district_heating": {
        "label": "Vienna District Heating (Fernwärme)",
        "efficiency": 0.96,
        "is_electric": False,
        "ef_kg_per_kwh": 0.145,   # Vienna district heating indicative factor
        "price_eur_kwh": 0.13,
    },
    "heat_pump": {
        "label": "Air/Ground-Source Heat Pump",
        "efficiency": 3.8,        # Overridden by variant COP
        "is_electric": True,
        "ef_kg_per_kwh": 0.227,
        "price_eur_kwh": 0.24,
    },
}

# Peak solar irradiance by facade orientation [W/m²] for Vienna summer peak
ORIENTATION_PEAK_SOLAR_W_M2 = {
    "S": 520.0,
    "SW": 560.0,
    "SE": 510.0,
    "W": 540.0,
    "E": 470.0,
    "N": 160.0,
    "NW": 280.0,
    "NE": 260.0,
    "INT": 0.0,
}

# Winter usable solar gain factor [kWh/(m²·a)] per m² of glazing
ORIENTATION_WINTER_SOLAR_KWH_M2 = {
    "S": 240.0,
    "SW": 200.0,
    "SE": 200.0,
    "W": 145.0,
    "E": 145.0,
    "N": 75.0,
    "NW": 100.0,
    "NE": 100.0,
    "INT": 0.0,
}

# Configurable QA thresholds (explicitly separated from statutory limits)
QA_THRESHOLDS = {
    "oib_2023_non_res_u_wall_max": 0.35,       # OIB-RL 6 (2023) non-residential exterior wall limit
    "oib_2023_non_res_u_window_max": 1.70,     # OIB-RL 6 (2023) non-residential window limit
    "target_u_window_max": 1.40,               # Configurable high-performance target (matches residential OIB limit)
    "glazing_ratio_warning_pct": 58.0,         # Configurable facade glazing ratio screening threshold
    "summer_g_shaded_threshold": 0.30,         # Effective summer g-value threshold with external shading
    "ventilation_wrg_min_ach": 1.2,            # ACH threshold where heat recovery is recommended
    "ventilation_wrg_min_eff": 0.30,           # Minimum WRG efficiency heuristic
    "target_lpd_w_m2": 10.0,                   # Configurable modern LED lighting target (W/m²)
    "cooling_density_high_w_m2": 100.0,        # Configurable comfort HVAC cooling density threshold (W/m²)
    "max_heat_recovery_eff": 0.95,             # Physical upper bound for heat recovery efficiency
}


# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------
@dataclass
class ZoneInput:
    zone_id: str
    name: str
    use_type: str
    orientation: str
    floor_area_m2: float
    ceiling_height_m: float
    ext_wall_area_m2: float
    window_area_m2: float
    u_wall: float
    u_window: float
    g_value: float
    air_change_rate_h: float
    heat_recovery_eff: float
    lighting_w_m2: float
    equipment_w_m2: float
    occupancy_persons: int
    plan_x: float = 0.0
    plan_y: float = 0.0
    plan_w: float = 0.0
    plan_h: float = 0.0
    missing_fields: List[str] = field(default_factory=list)
    parse_errors: List[str] = field(default_factory=list)


@dataclass
class ScenarioParams:
    heating_system: str = "gas_boiler"
    heat_pump_cop: float = 3.8
    heat_recovery_override: Optional[float] = None   # 0.0..0.90 (None = use zone values)
    window_u_target: Optional[float] = None          # W/m²K cap if upgraded
    g_value_target: Optional[float] = None           # Summer external solar shading cap
    lighting_w_m2_target: Optional[float] = None     # LED retrofit cap
    pv_roof_area_m2: float = 0.0                     # Rooftop PV area [m²]
    cooling_eer: float = 3.2                         # Chiller / VRF seasonal EER


@dataclass
class QAIssue:
    zone_id: str
    zone_name: str
    severity: str       # "error" | "warning" | "info"
    code: str
    category: str       # "invalid_data" | "missing_data" | "statutory_reference" | "engineering_target"
    message: str
    recommendation: str


# ---------------------------------------------------------------------------
# Illustrative Sample Dataset: Vienna Office Building (2,400 m², 12 Zones)
# ---------------------------------------------------------------------------
def get_sample_vienna_office() -> List[Dict[str, Any]]:
    zones = [
        ZoneInput(
            zone_id="Z01", name="Open Office South-West", use_type="Office",
            orientation="SW", floor_area_m2=340.0, ceiling_height_m=3.2,
            ext_wall_area_m2=135.0, window_area_m2=112.0, u_wall=0.28, u_window=1.35,
            g_value=0.58, air_change_rate_h=0.9, heat_recovery_eff=0.55,
            lighting_w_m2=11.5, equipment_w_m2=14.0, occupancy_persons=28,
            plan_x=40, plan_y=360, plan_w=290, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z02", name="Open Office South-East", use_type="Office",
            orientation="SE", floor_area_m2=340.0, ceiling_height_m=3.2,
            ext_wall_area_m2=130.0, window_area_m2=118.0, u_wall=0.28, u_window=1.35,
            g_value=0.58, air_change_rate_h=0.9, heat_recovery_eff=0.55,
            lighting_w_m2=11.5, equipment_w_m2=14.0, occupancy_persons=28,
            plan_x=700, plan_y=360, plan_w=260, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z03", name="Executive & Boardroom", use_type="Meeting",
            orientation="S", floor_area_m2=180.0, ceiling_height_m=3.4,
            ext_wall_area_m2=55.0, window_area_m2=96.0, u_wall=0.30, u_window=1.55,
            g_value=0.64, air_change_rate_h=1.4, heat_recovery_eff=0.40,
            lighting_w_m2=12.8, equipment_w_m2=12.0, occupancy_persons=18,
            plan_x=550, plan_y=360, plan_w=150, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z04", name="Main Atrium & Reception", use_type="Atrium",
            orientation="S", floor_area_m2=260.0, ceiling_height_m=6.0,
            ext_wall_area_m2=95.0, window_area_m2=135.0, u_wall=0.32, u_window=1.45,
            g_value=0.62, air_change_rate_h=1.2, heat_recovery_eff=0.0,
            lighting_w_m2=11.0, equipment_w_m2=6.0, occupancy_persons=15,
            plan_x=330, plan_y=360, plan_w=220, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z05", name="Open Office North-West", use_type="Office",
            orientation="NW", floor_area_m2=300.0, ceiling_height_m=3.2,
            ext_wall_area_m2=145.0, window_area_m2=62.0, u_wall=0.26, u_window=1.10,
            g_value=0.52, air_change_rate_h=0.8, heat_recovery_eff=0.65,
            lighting_w_m2=9.5, equipment_w_m2=12.0, occupancy_persons=24,
            plan_x=40, plan_y=40, plan_w=290, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z06", name="Open Office North-East", use_type="Office",
            orientation="NE", floor_area_m2=300.0, ceiling_height_m=3.2,
            ext_wall_area_m2=145.0, window_area_m2=62.0, u_wall=0.26, u_window=1.10,
            g_value=0.52, air_change_rate_h=0.8, heat_recovery_eff=0.65,
            lighting_w_m2=9.5, equipment_w_m2=12.0, occupancy_persons=24,
            plan_x=640, plan_y=40, plan_w=320, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z07", name="Conference & Seminar Hall", use_type="Conference",
            orientation="E", floor_area_m2=210.0, ceiling_height_m=3.6,
            ext_wall_area_m2=78.0, window_area_m2=52.0, u_wall=0.29, u_window=1.25,
            g_value=0.55, air_change_rate_h=2.2, heat_recovery_eff=0.0,
            lighting_w_m2=11.0, equipment_w_m2=10.0, occupancy_persons=45,
            plan_x=740, plan_y=240, plan_w=220, plan_h=120,
        ),
        ZoneInput(
            zone_id="Z08", name="Cafeteria & Break Lounge", use_type="Cafeteria",
            orientation="W", floor_area_m2=160.0, ceiling_height_m=3.2,
            ext_wall_area_m2=65.0, window_area_m2=46.0, u_wall=0.30, u_window=1.30,
            g_value=0.58, air_change_rate_h=1.8, heat_recovery_eff=0.45,
            lighting_w_m2=13.5, equipment_w_m2=24.0, occupancy_persons=32,
            plan_x=40, plan_y=240, plan_w=200, plan_h=120,
        ),
        ZoneInput(
            zone_id="Z09", name="Server & IT Core", use_type="Server",
            orientation="INT", floor_area_m2=70.0, ceiling_height_m=3.2,
            ext_wall_area_m2=0.0, window_area_m2=0.0, u_wall=0.25, u_window=1.00,
            g_value=0.50, air_change_rate_h=0.5, heat_recovery_eff=0.0,
            lighting_w_m2=8.0, equipment_w_m2=165.0, occupancy_persons=2,
            plan_x=500, plan_y=140, plan_w=140, plan_h=100,
        ),
        ZoneInput(
            zone_id="Z10", name="Engineering Lab & Print", use_type="Lab",
            orientation="N", floor_area_m2=120.0, ceiling_height_m=3.2,
            ext_wall_area_m2=64.0, window_area_m2=24.0, u_wall=0.42, u_window=1.20,
            g_value=0.52, air_change_rate_h=1.3, heat_recovery_eff=0.50,
            lighting_w_m2=12.0, equipment_w_m2=35.0, occupancy_persons=8,
            plan_x=330, plan_y=40, plan_w=170, plan_h=200,
        ),
        ZoneInput(
            zone_id="Z11", name="Meeting Pods West", use_type="Meeting",
            orientation="W", floor_area_m2=60.0, ceiling_height_m=3.0,
            ext_wall_area_m2=28.0, window_area_m2=16.0, u_wall=0.27, u_window=1.15,
            g_value=0.54, air_change_rate_h=1.5, heat_recovery_eff=0.65,
            lighting_w_m2=10.0, equipment_w_m2=10.0, occupancy_persons=12,
            plan_x=240, plan_y=240, plan_w=110, plan_h=120,
        ),
        ZoneInput(
            zone_id="Z12", name="Technical Core & Archive", use_type="Utility",
            orientation="N", floor_area_m2=60.0, ceiling_height_m=3.2,
            ext_wall_area_m2=38.0, window_area_m2=0.0, u_wall=0.30, u_window=1.00,
            g_value=0.50, air_change_rate_h=0.4, heat_recovery_eff=0.50,
            lighting_w_m2=6.0, equipment_w_m2=4.0, occupancy_persons=2,
            plan_x=500, plan_y=40, plan_w=140, plan_h=100,
        ),
    ]
    return [asdict(z) for z in zones]


# ---------------------------------------------------------------------------
# Smart CSV Column Mapper (German & English BIM/Revit/Excel Headers)
# ---------------------------------------------------------------------------
COLUMN_ALIASES: Dict[str, List[str]] = {
    "zone_id": ["zone_id", "id", "raum_id", "raumnummer", "nr", "zone"],
    "name": ["name", "zone_name", "raumname", "raum", "room", "room_name", "bezeichnung"],
    "use_type": ["use_type", "nutzung", "nutzungsart", "type", "category", "raumtyp"],
    "orientation": ["orientation", "ausrichtung", "himmelsrichtung", "facade", "orient"],
    "floor_area_m2": ["floor_area_m2", "area", "flaeche", "ngf", "flaeche_ngf", "area_m2", "m2"],
    "ceiling_height_m": ["ceiling_height_m", "height", "hoehe", "raumhoehe", "height_m"],
    "ext_wall_area_m2": ["ext_wall_area_m2", "wall_area", "aussenwand", "wandflaeche", "wand_m2"],
    "window_area_m2": ["window_area_m2", "window_area", "fensterflaeche", "fenster_m2", "glazing_m2"],
    "u_wall": ["u_wall", "u_wert_wand", "u_wand", "wall_u"],
    "u_window": ["u_window", "u_wert_fenster", "u_fenster", "window_u", "uw"],
    "g_value": ["g_value", "g_wert", "shgc", "solar_factor"],
    "air_change_rate_h": ["air_change_rate_h", "ach", "luftwechsel", "luftwechselrate", "n_h"],
    "heat_recovery_eff": ["heat_recovery_eff", "wrg", "heat_recovery", "eta_wrg", "wrg_eff"],
    "lighting_w_m2": ["lighting_w_m2", "lighting", "beleuchtung", "lpd", "beleuchtung_w_m2"],
    "equipment_w_m2": ["equipment_w_m2", "equipment", "geraete", "it_load", "plug_loads"],
    "occupancy_persons": ["occupancy_persons", "occupancy", "personen", "persons", "belegung"],
}


def _normalize_header(h: str) -> str:
    return (
        h.strip().lower()
        .replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
        .replace(" ", "_").replace("-", "_").replace("(", "").replace(")", "").replace("/", "_")
    )


def parse_csv_schedule(csv_text: str) -> Tuple[List[Dict[str, Any]], Dict[str, str]]:
    """Parse an uploaded CSV (comma or semicolon delimited), auto-map headers, and track missing/invalid cells."""
    sample_line = csv_text.splitlines()[0] if csv_text.strip() else ""
    delimiter = ";" if sample_line.count(";") > sample_line.count(",") else ","
    reader = csv.DictReader(io.StringIO(csv_text.strip()), delimiter=delimiter)
    raw_headers = reader.fieldnames or []

    mapping: Dict[str, str] = {}
    for raw_h in raw_headers:
        norm = _normalize_header(raw_h)
        for target_field, aliases in COLUMN_ALIASES.items():
            if norm == target_field or norm in aliases:
                mapping[target_field] = raw_h
                break

    rows = list(reader)
    zones: List[Dict[str, Any]] = []
    cols = max(1, math.ceil(math.sqrt(max(1, len(rows)))))
    grid_rows = max(1, math.ceil(max(1, len(rows)) / cols))
    cell_w = 920.0 / cols
    cell_h = 520.0 / grid_rows

    for idx, row in enumerate(rows):
        missing_fields: List[str] = []
        parse_errors: List[str] = []

        def _f(key: str, default: float) -> float:
            raw_col = mapping.get(key)
            if not raw_col:
                missing_fields.append(key)
                return default
            raw_val = row.get(raw_col)
            if raw_val is None or str(raw_val).strip() == "":
                missing_fields.append(key)
                return default
            val_str = str(raw_val).strip().replace(",", ".")
            try:
                val = float(val_str)
                # Convert percentage WRG (e.g., 75 -> 0.75) ONLY when clearly in 2..100 range;
                # values > 100 or between 1.0 and 2.0 (e.g. 1.5) are preserved so validator flags them!
                if key == "heat_recovery_eff" and 2.0 <= val <= 100.0:
                    val = val / 100.0
                return val
            except ValueError:
                parse_errors.append(f"{key}='{raw_val}'")
                return default

        def _s(key: str, default: str) -> str:
            raw_col = mapping.get(key)
            if not raw_col or row.get(raw_col) is None or str(row.get(raw_col)).strip() == "":
                return default
            return str(row[raw_col]).strip()

        r_idx = idx // cols
        c_idx = idx % cols
        z = ZoneInput(
            zone_id=_s("zone_id", f"Z{idx + 1:02d}"),
            name=_s("name", f"Zone {idx + 1}"),
            use_type=_s("use_type", "Office"),
            orientation=_s("orientation", "S").upper(),
            floor_area_m2=_f("floor_area_m2", 100.0),
            ceiling_height_m=_f("ceiling_height_m", 3.2),
            ext_wall_area_m2=_f("ext_wall_area_m2", 45.0),
            window_area_m2=_f("window_area_m2", 20.0),
            u_wall=_f("u_wall", 0.30),
            u_window=_f("u_window", 1.20),
            g_value=_f("g_value", 0.55),
            air_change_rate_h=_f("air_change_rate_h", 1.0),
            heat_recovery_eff=_f("heat_recovery_eff", 0.50),
            lighting_w_m2=_f("lighting_w_m2", 10.0),
            equipment_w_m2=_f("equipment_w_m2", 12.0),
            occupancy_persons=int(round(_f("occupancy_persons", 8.0))),
            plan_x=round(40.0 + c_idx * cell_w, 1),
            plan_y=round(40.0 + r_idx * cell_h, 1),
            plan_w=round(cell_w, 1),
            plan_h=round(cell_h, 1),
            missing_fields=missing_fields,
            parse_errors=parse_errors,
        )
        zones.append(asdict(z))

    return zones, mapping


# ---------------------------------------------------------------------------
# QA Validation Engine (Stage 1 Invalid/Missing + Stage 3 Engineering Rules)
# ---------------------------------------------------------------------------
def validate_zone_inputs(z: ZoneInput) -> Tuple[List[QAIssue], bool]:
    """Validate physical input bounds and missing CSV fields BEFORE calculation."""
    issues: List[QAIssue] = []
    has_blocking_error = False

    if z.missing_fields:
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="warning",
            code="MISSING_DATA", category="missing_data",
            message=f"Missing/blank CSV inputs ({', '.join(z.missing_fields)}). Indicative default values were substituted.",
            recommendation="Populate missing columns in the source BIM/Excel schedule before relying on zone estimates.",
        ))

    if z.parse_errors:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_FORMAT", category="invalid_data",
            message=f"Non-numeric values detected: {', '.join(z.parse_errors)}.",
            recommendation="Correct malformed numeric cells in the CSV schedule.",
        ))

    if z.floor_area_m2 <= 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_AREA", category="invalid_data",
            message=f"Invalid floor area ({z.floor_area_m2} m²). Floor area must be > 0 m².",
            recommendation="Calculation halted for this zone. Fix missing or non-positive NGF area.",
        ))

    if z.ceiling_height_m <= 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_DIMENSION", category="invalid_data",
            message=f"Invalid ceiling height ({z.ceiling_height_m} m). Must be > 0 m.",
            recommendation="Calculation halted for this zone. Enter a valid room height (e.g., 2.5–6.0 m).",
        ))

    if z.ext_wall_area_m2 < 0 or z.window_area_m2 < 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_DIMENSION", category="invalid_data",
            message=f"Negative envelope area (wall={z.ext_wall_area_m2} m², window={z.window_area_m2} m²).",
            recommendation="Calculation halted for this zone. Envelope areas must be ≥ 0 m².",
        ))

    if z.u_wall < 0 or z.u_window < 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_U_VALUE", category="invalid_data",
            message=f"Negative U-value detected (U_wall={z.u_wall}, U_window={z.u_window} W/m²K).",
            recommendation="Calculation halted for this zone. U-values must be ≥ 0 W/m²K.",
        ))

    if z.g_value < 0.0 or z.g_value > 1.0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_G_VALUE", category="invalid_data",
            message=f"Solar g-value ({z.g_value}) is outside the physical range 0.0–1.0.",
            recommendation="Calculation halted for this zone. Enter a glazing g-value between 0.10 and 0.85.",
        ))

    if z.air_change_rate_h < 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_VENTILATION", category="invalid_data",
            message=f"Negative air change rate ({z.air_change_rate_h} 1/h).",
            recommendation="Calculation halted for this zone. Air change rate must be ≥ 0 1/h.",
        ))

    if z.heat_recovery_eff < 0.0 or z.heat_recovery_eff > QA_THRESHOLDS["max_heat_recovery_eff"]:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_HEAT_RECOVERY", category="invalid_data",
            message=f"Heat recovery efficiency ({z.heat_recovery_eff}) is outside supported range 0.00–{QA_THRESHOLDS['max_heat_recovery_eff']:.2f}.",
            recommendation="Calculation halted for this zone. Enter η_WRG between 0.0 and 0.95 (or 0–95%).",
        ))

    if z.lighting_w_m2 < 0 or z.equipment_w_m2 < 0 or z.occupancy_persons < 0:
        has_blocking_error = True
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="INVALID_INTERNAL_LOAD", category="invalid_data",
            message=f"Negative internal load/occupancy (lighting={z.lighting_w_m2}, equip={z.equipment_w_m2}, occ={z.occupancy_persons}).",
            recommendation="Calculation halted for this zone. Internal loads and occupancy must be ≥ 0.",
        ))

    return issues, not has_blocking_error


def validate_zone_engineering(
    z: ZoneInput,
    eff_u_win: float,
    eff_g_summer: float,
    eff_wrg: float,
    eff_lpd: float,
    peak_cooling_w_m2: float,
) -> List[QAIssue]:
    """Engineering & reference-limit QA checks run on valid zones."""
    issues: List[QAIssue] = []
    t = QA_THRESHOLDS
    facade_area = z.ext_wall_area_m2 + z.window_area_m2
    glazing_ratio_pct = (z.window_area_m2 / facade_area) * 100.0 if facade_area > 0 else 0.0

    # 1. Window U-value: distinguish OIB-RL 6 (2023) non-residential limit (1.70) from engineering target (1.40)
    if z.window_area_m2 > 0:
        if eff_u_win > t["oib_2023_non_res_u_window_max"]:
            issues.append(QAIssue(
                zone_id=z.zone_id, zone_name=z.name, severity="error",
                code="OIB_U_WINDOW_NONRES", category="statutory_reference",
                message=(
                    f"Window U-value ({eff_u_win:.2f} W/m²K) exceeds OIB-RL 6 (2023) "
                    f"non-residential building limit ({t['oib_2023_non_res_u_window_max']:.2f} W/m²K)."
                ),
                recommendation="Upgrade glazing to meet OIB-RL 6 (2023) non-residential minimum (≤ 1.70 W/m²K; triple glazing ≤ 0.85 W/m²K recommended).",
            ))
        elif eff_u_win > t["target_u_window_max"]:
            issues.append(QAIssue(
                zone_id=z.zone_id, zone_name=z.name, severity="warning",
                code="TARGET_U_WINDOW", category="engineering_target",
                message=(
                    f"Window U-value ({eff_u_win:.2f} W/m²K) exceeds configurable high-performance target "
                    f"({t['target_u_window_max']:.2f} W/m²K). Note: OIB-RL 6 (2023) non-residential limit is 1.70 W/m²K."
                ),
                recommendation="Consider triple glazing (U ≤ 0.80–1.00 W/m²K) to lower heating demand and winter cold-downdraft.",
            ))

    # 2. Exterior wall U-value: OIB-RL 6 (2023) non-residential exterior wall limit (0.35 W/m²K)
    if z.ext_wall_area_m2 > 0 and z.u_wall > t["oib_2023_non_res_u_wall_max"]:
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="warning",
            code="OIB_U_WALL", category="statutory_reference",
            message=(
                f"Exterior wall U-value ({z.u_wall:.2f} W/m²K) exceeds OIB-RL 6 (2023) "
                f"exterior wall reference limit ({t['oib_2023_non_res_u_wall_max']:.2f} W/m²K)."
            ),
            recommendation="Verify wall assembly insulation layer or evaluate exterior thermal retrofit.",
        ))

    # 3. High Glazing Ratio vs. Effective Summer Solar Gain
    if glazing_ratio_pct > t["glazing_ratio_warning_pct"] and z.orientation in ("S", "SW", "SE", "W"):
        if eff_g_summer > t["summer_g_shaded_threshold"]:
            issues.append(QAIssue(
                zone_id=z.zone_id, zone_name=z.name, severity="error",
                code="HIGH_GLAZING_UNSHADED", category="engineering_target",
                message=(
                    f"High glazing ratio ({glazing_ratio_pct:.0f}% > {t['glazing_ratio_warning_pct']:.0f}% target) "
                    f"on {z.orientation} facade with high summer solar factor (g_eff={eff_g_summer:.2f} > {t['summer_g_shaded_threshold']:.2f})."
                ),
                recommendation="Install external automated solar shading (g_eff ≤ 0.25–0.30) to control summer overheating.",
            ))
        else:
            issues.append(QAIssue(
                zone_id=z.zone_id, zone_name=z.name, severity="warning",
                code="HIGH_GLAZING_RATIO", category="engineering_target",
                message=(
                    f"Facade glazing ratio remains high ({glazing_ratio_pct:.0f}% > {t['glazing_ratio_warning_pct']:.0f}% target) "
                    f"on {z.orientation} facade, though external shading reduces summer g_eff to {eff_g_summer:.2f}."
                ),
                recommendation="Verify glazing thermal comfort (winter downdraft/asymmetry) and shading control automation.",
            ))

    # 4. Heat recovery heuristic for high-ventilation zones
    if z.air_change_rate_h >= t["ventilation_wrg_min_ach"] and eff_wrg < t["ventilation_wrg_min_eff"]:
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="NO_HEAT_RECOVERY", category="engineering_target",
            message=(
                f"High ventilation rate ({z.air_change_rate_h:.1f} 1/h ≥ {t['ventilation_wrg_min_ach']:.1f}) "
                f"with low heat recovery ({eff_wrg * 100:.0f}% < {t['ventilation_wrg_min_eff'] * 100:.0f}% engineering threshold)."
            ),
            recommendation="Evaluate rotary or plate heat recovery (η_WRG ≥ 75%) on the AHU serving this zone.",
        ))

    # 5. Lighting Power Density (threshold and message aligned at 10.0 W/m²)
    if eff_lpd > t["target_lpd_w_m2"]:
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="warning",
            code="HIGH_LPD", category="engineering_target",
            message=(
                f"Lighting power density ({eff_lpd:.1f} W/m²) exceeds configurable modern LED target "
                f"(≤ {t['target_lpd_w_m2']:.1f} W/m²)."
            ),
            recommendation="Retrofit to DALI-dimmable LED luminaires (~6–8 W/m²) with daylight/presence control.",
        ))

    # 6. High Peak Cooling Load Density (tailored by room use_type)
    if peak_cooling_w_m2 > t["cooling_density_high_w_m2"]:
        if z.use_type.lower() == "server":
            rec = "Use dedicated precision cooling (CRAC/CRAH), cold-aisle containment, or server waste-heat recovery."
        elif z.use_type.lower() in ("atrium", "meeting", "conference"):
            rec = "Reduce solar gains via external automated blinds (g_eff ≤ 0.25), add demand-controlled ventilation, or evaluate chilled beams/ceilings."
        else:
            rec = "Reduce facade solar gains (external shading), lower internal lighting/IT heat loads, or evaluate water-based chilled ceilings / TABS."
        issues.append(QAIssue(
            zone_id=z.zone_id, zone_name=z.name, severity="error",
            code="CRITICAL_COOLING_DENSITY", category="engineering_target",
            message=(
                f"Estimated peak cooling density ({peak_cooling_w_m2:.0f} W/m²) exceeds configurable "
                f"comfort HVAC screening limit ({t['cooling_density_high_w_m2']:.0f} W/m²) for {z.use_type} zone."
            ),
            recommendation=rec,
        ))

    return issues


# ---------------------------------------------------------------------------
# Core Building Physics Engine
# ---------------------------------------------------------------------------
def _compute_single_scenario(
    zones: List[ZoneInput],
    params: ScenarioParams,
) -> Dict[str, Any]:
    c = VIENNA_CLIMATE
    dt_heat = c["indoor_heating_temp_c"] - c["design_outdoor_temp_c"]      # 31 K
    dt_cool = c["summer_outdoor_temp_c"] - c["indoor_cooling_temp_c"]      # 8 K
    hdd = c["heating_degree_days_kd"]
    op_hours = c["operating_hours_per_year"]

    sys_cfg = HEATING_SYSTEMS.get(params.heating_system, HEATING_SYSTEMS["gas_boiler"])
    heat_eff = params.heat_pump_cop if params.heating_system == "heat_pump" else sys_cfg["efficiency"]

    zone_results: List[Dict[str, Any]] = []
    all_issues: List[QAIssue] = []
    invalid_zone_count = 0

    for z in zones:
        input_issues, is_valid = validate_zone_inputs(z)

        if not is_valid:
            invalid_zone_count += 1
            all_issues.extend(input_issues)
            zone_results.append({
                "zone_id": z.zone_id,
                "name": z.name,
                "use_type": z.use_type,
                "orientation": z.orientation,
                "calculation_valid": False,
                "floor_area_m2": round(z.floor_area_m2, 1),
                "volume_m3": 0.0,
                "glazing_ratio_pct": 0.0,
                "effective_u_window": round(z.u_window, 2),
                "effective_u_wall": round(z.u_wall, 2),
                "effective_g_value": round(z.g_value, 2),
                "effective_g_winter": round(z.g_value, 2),
                "effective_heat_recovery_pct": round(z.heat_recovery_eff * 100.0, 0),
                "effective_lighting_w_m2": round(z.lighting_w_m2, 1),
                "air_change_rate_h": round(z.air_change_rate_h, 2),
                "occupancy_persons": z.occupancy_persons,
                "plan": {"x": z.plan_x, "y": z.plan_y, "w": z.plan_w, "h": z.plan_h},
                "metrics": {
                    "h_t_w_k": 0.0, "h_v_w_k": 0.0,
                    "peak_heating_kw": 0.0, "peak_heating_w_m2": 0.0,
                    "peak_heating_trans_pct": 0.0, "peak_heating_vent_pct": 0.0,
                    "peak_cooling_kw": 0.0, "peak_cooling_w_m2": 0.0,
                    "cooling_solar_kw": 0.0, "cooling_internal_kw": 0.0,
                    "annual_heating_kwh": 0.0, "annual_heating_kwh_m2": 0.0,
                    "annual_cooling_el_kwh": 0.0, "annual_lighting_kwh": 0.0,
                    "annual_equip_kwh": 0.0, "annual_total_final_kwh": 0.0,
                    "annual_total_kwh_m2": 0.0,
                },
                "qa_level": "high",
                "issues": [asdict(i) for i in input_issues],
            })
            continue

        area = z.floor_area_m2
        volume = area * z.ceiling_height_m

        # Effective parameters under scenario upgrades
        u_win = min(z.u_window, params.window_u_target) if params.window_u_target is not None else z.u_window
        # External automated shading applies to SUMMER cooling; winter uses unshaded glazing g_value
        g_val_summer = min(z.g_value, params.g_value_target) if params.g_value_target is not None else z.g_value
        g_val_winter = z.g_value
        lpd = min(z.lighting_w_m2, params.lighting_w_m2_target) if params.lighting_w_m2_target is not None else z.lighting_w_m2
        if params.heat_recovery_override is not None:
            eta_wrg = z.heat_recovery_eff if z.use_type == "Server" else max(z.heat_recovery_eff, params.heat_recovery_override)
        else:
            eta_wrg = z.heat_recovery_eff

        # 1. Transmission heat loss coefficient H_T [W/K]
        h_t_wall = z.ext_wall_area_m2 * z.u_wall
        h_t_win = z.window_area_m2 * u_win
        h_t_bridge = area * 0.08
        h_t = h_t_wall + h_t_win + h_t_bridge

        # 2. Ventilation heat loss coefficient H_V [W/K]
        h_v = 0.34 * z.air_change_rate_h * volume * (1.0 - eta_wrg)

        # 3. Design Peak Heating Load [W] & [W/m²]
        peak_heat_trans_w = h_t * dt_heat
        peak_heat_vent_w = h_v * dt_heat
        peak_heating_w = max(0.0, peak_heat_trans_w + peak_heat_vent_w)
        peak_heating_w_m2 = peak_heating_w / area

        # 4. Design Peak Cooling Load [W] & [W/m²]
        # Apply VDI 2078 / ÖNORM H 6040 medium-mass solar attenuation (0.80) and
        # non-simultaneous office internal-gain diversity (0.85; Server rooms remain 1.0)
        is_server = z.use_type.lower() == "server"
        f_solar_stor = c["solar_storage_factor"]
        f_int_div = 1.0 if is_server else c["internal_diversity_factor"]

        peak_solar_irrad = ORIENTATION_PEAK_SOLAR_W_M2.get(z.orientation, 350.0)
        q_solar_w = z.window_area_m2 * g_val_summer * peak_solar_irrad * 0.72 * f_solar_stor
        q_lighting_w = area * lpd
        q_equip_w = area * z.equipment_w_m2
        q_occ_w = z.occupancy_persons * 85.0
        q_internal_peak_w = (q_lighting_w + q_equip_w + q_occ_w) * f_int_div
        q_cond_cool_w = (h_t + 0.5 * h_v) * dt_cool
        peak_cooling_w = max(0.0, q_solar_w + q_internal_peak_w + q_cond_cool_w)
        peak_cooling_w_m2 = peak_cooling_w / area

        # 5. Annual Heating Demand [kWh/a] (uses unshaded g_val_winter for passive winter gains)
        gross_heat_kwh = (h_t + h_v) * hdd * 24.0 / 1000.0
        winter_solar_kwh = z.window_area_m2 * g_val_winter * ORIENTATION_WINTER_SOLAR_KWH_M2.get(z.orientation, 140.0) * 0.72
        winter_internal_kwh = (q_lighting_w * 0.6 + q_equip_w * 0.7 + q_occ_w * 0.6) * (op_hours * 0.55) / 1000.0
        usable_gains_kwh = min(gross_heat_kwh * 0.65, 0.78 * (winter_solar_kwh + winter_internal_kwh))
        annual_heating_kwh = max(0.0, gross_heat_kwh - usable_gains_kwh)
        annual_heating_kwh_m2 = annual_heating_kwh / area

        # 6. Annual Cooling & Electricity Demand [kWh/a]
        cool_hours = 4800.0 if is_server else c["cooling_full_load_hours"]
        annual_cooling_thermal_kwh = (peak_cooling_w * cool_hours) / 1000.0
        annual_cooling_el_kwh = annual_cooling_thermal_kwh / max(1.5, params.cooling_eer)

        equip_hours = 8760.0 if is_server else (op_hours * 0.75)
        light_hours = op_hours * 0.80
        annual_lighting_kwh = (q_lighting_w * light_hours) / 1000.0
        annual_equip_kwh = (q_equip_w * equip_hours) / 1000.0

        # Gross zone final energy (pre-PV)
        annual_heating_final_kwh = annual_heating_kwh / max(0.5, heat_eff)
        annual_total_final_kwh = annual_heating_final_kwh + annual_cooling_el_kwh + annual_lighting_kwh + annual_equip_kwh
        annual_total_kwh_m2 = annual_total_final_kwh / area

        # Engineering QA rules
        eng_issues = validate_zone_engineering(
            z=z,
            eff_u_win=u_win,
            eff_g_summer=g_val_summer,
            eff_wrg=eta_wrg,
            eff_lpd=lpd,
            peak_cooling_w_m2=peak_cooling_w_m2,
        )
        z_issues = input_issues + eng_issues
        all_issues.extend(z_issues)

        facade_area = z.ext_wall_area_m2 + z.window_area_m2
        glazing_ratio_pct = round((z.window_area_m2 / facade_area) * 100.0, 1) if facade_area > 0 else 0.0

        issue_severities = {i.severity for i in z_issues}
        if "error" in issue_severities:
            qa_level = "high"
        elif "warning" in issue_severities:
            qa_level = "medium"
        else:
            qa_level = "normal"

        zone_results.append({
            "zone_id": z.zone_id,
            "name": z.name,
            "use_type": z.use_type,
            "orientation": z.orientation,
            "calculation_valid": True,
            "floor_area_m2": round(area, 1),
            "volume_m3": round(volume, 1),
            "glazing_ratio_pct": glazing_ratio_pct,
            "effective_u_window": round(u_win, 2),
            "effective_u_wall": round(z.u_wall, 2),
            "effective_g_value": round(g_val_summer, 2),
            "effective_g_winter": round(g_val_winter, 2),
            "effective_heat_recovery_pct": round(eta_wrg * 100.0, 0),
            "effective_lighting_w_m2": round(lpd, 1),
            "air_change_rate_h": round(z.air_change_rate_h, 2),
            "occupancy_persons": z.occupancy_persons,
            "plan": {"x": z.plan_x, "y": z.plan_y, "w": z.plan_w, "h": z.plan_h},
            "metrics": {
                "h_t_w_k": round(h_t, 1),
                "h_v_w_k": round(h_v, 1),
                "peak_heating_kw": round(peak_heating_w / 1000.0, 2),
                "peak_heating_w_m2": round(peak_heating_w_m2, 1),
                "peak_heating_trans_pct": round((peak_heat_trans_w / max(1.0, peak_heating_w)) * 100.0, 1),
                "peak_heating_vent_pct": round((peak_heat_vent_w / max(1.0, peak_heating_w)) * 100.0, 1),
                "peak_cooling_kw": round(peak_cooling_w / 1000.0, 2),
                "peak_cooling_w_m2": round(peak_cooling_w_m2, 1),
                "cooling_solar_kw": round(q_solar_w / 1000.0, 2),
                "cooling_internal_kw": round(q_internal_peak_w / 1000.0, 2),
                "annual_heating_kwh": round(annual_heating_kwh, 0),
                "annual_heating_kwh_m2": round(annual_heating_kwh_m2, 1),
                "annual_cooling_el_kwh": round(annual_cooling_el_kwh, 0),
                "annual_lighting_kwh": round(annual_lighting_kwh, 0),
                "annual_equip_kwh": round(annual_equip_kwh, 0),
                "annual_total_final_kwh": round(annual_total_final_kwh, 0),
                "annual_total_kwh_m2": round(annual_total_kwh_m2, 1),
            },
            "qa_level": qa_level,
            "issues": [asdict(i) for i in z_issues],
        })

    # Building totals (only valid zones included in sums)
    valid_zones = [z for z in zone_results if z["calculation_valid"]]
    total_area = sum(z["floor_area_m2"] for z in valid_zones)
    total_peak_heat_kw = sum(z["metrics"]["peak_heating_kw"] for z in valid_zones)
    total_peak_cool_kw = sum(z["metrics"]["peak_cooling_kw"] for z in valid_zones)
    total_heat_demand_kwh = sum(z["metrics"]["annual_heating_kwh"] for z in valid_zones)
    total_cool_el_kwh = sum(z["metrics"]["annual_cooling_el_kwh"] for z in valid_zones)
    total_light_kwh = sum(z["metrics"]["annual_lighting_kwh"] for z in valid_zones)
    total_equip_kwh = sum(z["metrics"]["annual_equip_kwh"] for z in valid_zones)

    heating_final_kwh = total_heat_demand_kwh / max(0.5, heat_eff)
    non_heating_el_kwh = total_cool_el_kwh + total_light_kwh + total_equip_kwh
    total_el_demand_kwh = non_heating_el_kwh + (heating_final_kwh if sys_cfg["is_electric"] else 0.0)
    total_fuel_demand_kwh = 0.0 if sys_cfg["is_electric"] else heating_final_kwh

    # Reconciled Gross Final Energy (exact sum of valid zones before PV)
    gross_final_energy_kwh = total_fuel_demand_kwh + total_el_demand_kwh

    # Estimated Rooftop PV self-consumption (building level)
    pv_kwp = max(0.0, params.pv_roof_area_m2) * c["pv_kwp_per_m2"]
    pv_generation_kwh = pv_kwp * c["pv_yield_kwh_per_kwp"]
    pv_self_consumed_kwh = min(
        total_el_demand_kwh * c["pv_max_demand_coverage"],
        pv_generation_kwh * c["pv_self_consumption_ratio"],
    )
    net_grid_el_kwh = max(0.0, total_el_demand_kwh - pv_self_consumed_kwh)

    # Net Building Final Energy (Post-PV) = Gross Final Energy - PV Self-Consumed
    net_final_energy_kwh = total_fuel_demand_kwh + net_grid_el_kwh

    co2_heat_t = (total_fuel_demand_kwh * sys_cfg["ef_kg_per_kwh"]) / 1000.0
    co2_el_t = (net_grid_el_kwh * c["electricity_ef_kg_per_kwh"]) / 1000.0
    total_co2_t = co2_heat_t + co2_el_t

    annual_cost_eur = (
        total_fuel_demand_kwh * sys_cfg["price_eur_kwh"]
        + net_grid_el_kwh * c["electricity_price_eur_kwh"]
    )

    denom_area = total_area if total_area > 0 else 1.0

    return {
        "scenario": asdict(params),
        "heating_system_label": sys_cfg["label"],
        "summary": {
            "total_area_m2": round(total_area, 1),
            "zone_count": len(zone_results),
            "invalid_zone_count": invalid_zone_count,
            "peak_heating_kw": round(total_peak_heat_kw, 1),
            "peak_heating_w_m2": round((total_peak_heat_kw * 1000.0) / denom_area, 1) if total_area > 0 else 0.0,
            "peak_cooling_kw": round(total_peak_cool_kw, 1),
            "peak_cooling_w_m2": round((total_peak_cool_kw * 1000.0) / denom_area, 1) if total_area > 0 else 0.0,
            "annual_heating_kwh": round(total_heat_demand_kwh, 0),
            "annual_heating_kwh_m2": round(total_heat_demand_kwh / denom_area, 1) if total_area > 0 else 0.0,
            "annual_gross_final_energy_kwh": round(gross_final_energy_kwh, 0),
            "annual_gross_final_energy_kwh_m2": round(gross_final_energy_kwh / denom_area, 1) if total_area > 0 else 0.0,
            "pv_kwp": round(pv_kwp, 1),
            "pv_generation_kwh": round(pv_generation_kwh, 0),
            "pv_self_consumed_kwh": round(pv_self_consumed_kwh, 0),
            "pv_self_coverage_pct": round((pv_self_consumed_kwh / max(1.0, total_el_demand_kwh)) * 100.0, 1) if total_el_demand_kwh > 0 else 0.0,
            "annual_final_energy_kwh": round(net_final_energy_kwh, 0),
            "annual_final_energy_kwh_m2": round(net_final_energy_kwh / denom_area, 1) if total_area > 0 else 0.0,
            "annual_co2_tons": round(total_co2_t, 2),
            "annual_energy_cost_eur": round(annual_cost_eur, 0),
            "qa_error_count": sum(1 for i in all_issues if i.severity == "error"),
            "qa_warning_count": sum(1 for i in all_issues if i.severity == "warning"),
            "qa_total_issues": len(all_issues),
        },
        "zones": zone_results,
        "issues": [asdict(i) for i in all_issues],
    }


def _to_zone_input(d: Dict[str, Any]) -> ZoneInput:
    return ZoneInput(
        zone_id=str(d.get("zone_id", "Z00")),
        name=str(d.get("name", "Zone")),
        use_type=str(d.get("use_type", "Office")),
        orientation=str(d.get("orientation", "S")).upper(),
        floor_area_m2=float(d.get("floor_area_m2", 100.0)),
        ceiling_height_m=float(d.get("ceiling_height_m", 3.2)),
        ext_wall_area_m2=float(d.get("ext_wall_area_m2", 40.0)),
        window_area_m2=float(d.get("window_area_m2", 20.0)),
        u_wall=float(d.get("u_wall", 0.30)),
        u_window=float(d.get("u_window", 1.20)),
        g_value=float(d.get("g_value", 0.55)),
        air_change_rate_h=float(d.get("air_change_rate_h", 1.0)),
        heat_recovery_eff=float(d.get("heat_recovery_eff", 0.50)),
        lighting_w_m2=float(d.get("lighting_w_m2", 10.0)),
        equipment_w_m2=float(d.get("equipment_w_m2", 12.0)),
        occupancy_persons=int(round(float(d.get("occupancy_persons", 8)))),
        plan_x=float(d.get("plan_x", 0.0)),
        plan_y=float(d.get("plan_y", 0.0)),
        plan_w=float(d.get("plan_w", 0.0)),
        plan_h=float(d.get("plan_h", 0.0)),
        missing_fields=list(d.get("missing_fields", [])),
        parse_errors=list(d.get("parse_errors", [])),
    )


def _to_scenario_params(d: Optional[Dict[str, Any]]) -> ScenarioParams:
    if not d:
        return ScenarioParams()
    return ScenarioParams(
        heating_system=str(d.get("heating_system", "gas_boiler")),
        heat_pump_cop=float(d.get("heat_pump_cop", 3.8)),
        heat_recovery_override=(
            None if d.get("heat_recovery_override") is None else float(d["heat_recovery_override"])
        ),
        window_u_target=(
            None if d.get("window_u_target") is None else float(d["window_u_target"])
        ),
        g_value_target=(
            None if d.get("g_value_target") is None else float(d["g_value_target"])
        ),
        lighting_w_m2_target=(
            None if d.get("lighting_w_m2_target") is None else float(d["lighting_w_m2_target"])
        ),
        pv_roof_area_m2=float(d.get("pv_roof_area_m2", 0.0)),
        cooling_eer=float(d.get("cooling_eer", 3.2)),
    )


def run_analysis(payload: Dict[str, Any]) -> Dict[str, Any]:
    """Main entry point: runs Baseline + Variant scenarios and computes exact deltas."""
    csv_text = payload.get("csv_text")
    column_mapping: Optional[Dict[str, str]] = None

    if csv_text:
        raw_zones, column_mapping = parse_csv_schedule(csv_text)
    elif payload.get("zones"):
        raw_zones = payload["zones"]
    else:
        raw_zones = get_sample_vienna_office()

    zones = [_to_zone_input(z) for z in raw_zones]
    baseline_params = _to_scenario_params(payload.get("baseline"))
    variant_params = _to_scenario_params(payload.get("variant"))

    baseline = _compute_single_scenario(zones, baseline_params)
    variant = _compute_single_scenario(zones, variant_params)

    def _pct_delta(base_val: float, var_val: float) -> float:
        if base_val == 0:
            return 0.0
        return round(((var_val - base_val) / base_val) * 100.0, 1)

    b_sum = baseline["summary"]
    v_sum = variant["summary"]

    deltas = {
        "peak_heating_pct": _pct_delta(b_sum["peak_heating_kw"], v_sum["peak_heating_kw"]),
        "peak_cooling_pct": _pct_delta(b_sum["peak_cooling_kw"], v_sum["peak_cooling_kw"]),
        "annual_heating_pct": _pct_delta(b_sum["annual_heating_kwh"], v_sum["annual_heating_kwh"]),
        "annual_gross_final_energy_pct": _pct_delta(
            b_sum["annual_gross_final_energy_kwh"], v_sum["annual_gross_final_energy_kwh"]
        ),
        "annual_final_energy_pct": _pct_delta(b_sum["annual_final_energy_kwh"], v_sum["annual_final_energy_kwh"]),
        "annual_co2_pct": _pct_delta(b_sum["annual_co2_tons"], v_sum["annual_co2_tons"]),
        "annual_cost_savings_eur": round(b_sum["annual_energy_cost_eur"] - v_sum["annual_energy_cost_eur"], 0),
        "annual_co2_savings_tons": round(b_sum["annual_co2_tons"] - v_sum["annual_co2_tons"], 2),
    }

    return {
        "engine": "python-early-stage-estimator-v1.1",
        "disclaimer": DISCLAIMER_TEXT,
        "climate": VIENNA_CLIMATE,
        "tariffs": {
            "gas_boiler_eur_kwh": HEATING_SYSTEMS["gas_boiler"]["price_eur_kwh"],
            "district_heating_eur_kwh": HEATING_SYSTEMS["district_heating"]["price_eur_kwh"],
            "electricity_eur_kwh": VIENNA_CLIMATE["electricity_price_eur_kwh"],
        },
        "qa_thresholds": QA_THRESHOLDS,
        "column_mapping": column_mapping,
        "input_zones": [asdict(z) for z in zones],
        "baseline": baseline,
        "variant": variant,
        "deltas": deltas,
    }


def main() -> None:
    raw = sys.stdin.read().strip()
    payload = json.loads(raw) if raw else {}
    result = run_analysis(payload)
    sys.stdout.write(json.dumps(result))


if __name__ == "__main__":
    main()
