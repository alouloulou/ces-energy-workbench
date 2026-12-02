export interface ZoneInput {
  zone_id: string;
  name: string;
  use_type: string;
  orientation: string;
  floor_area_m2: number;
  ceiling_height_m: number;
  ext_wall_area_m2: number;
  window_area_m2: number;
  u_wall: number;
  u_window: number;
  g_value: number;
  air_change_rate_h: number;
  heat_recovery_eff: number;
  lighting_w_m2: number;
  equipment_w_m2: number;
  occupancy_persons: number;
  plan_x: number;
  plan_y: number;
  plan_w: number;
  plan_h: number;
  missing_fields?: string[];
  parse_errors?: string[];
}

export interface ScenarioParams {
  heating_system: "gas_boiler" | "district_heating" | "heat_pump";
  heat_pump_cop: number;
  heat_recovery_override: number | null;
  window_u_target: number | null;
  g_value_target: number | null;
  lighting_w_m2_target: number | null;
  pv_roof_area_m2: number;
  cooling_eer: number;
}

export interface QAIssue {
  zone_id: string;
  zone_name: string;
  severity: "error" | "warning" | "info";
  code: string;
  category?: "invalid_data" | "missing_data" | "statutory_reference" | "engineering_target";
  message: string;
  recommendation: string;
}

export interface ZoneMetrics {
  h_t_w_k: number;
  h_v_w_k: number;
  peak_heating_kw: number;
  peak_heating_w_m2: number;
  peak_heating_trans_pct: number;
  peak_heating_vent_pct: number;
  peak_cooling_kw: number;
  peak_cooling_w_m2: number;
  cooling_solar_kw: number;
  cooling_internal_kw: number;
  annual_heating_kwh: number;
  annual_heating_kwh_m2: number;
  annual_cooling_el_kwh: number;
  annual_lighting_kwh: number;
  annual_equip_kwh: number;
  annual_total_final_kwh: number;
  annual_total_kwh_m2: number;
}

export interface ZoneResult {
  zone_id: string;
  name: string;
  use_type: string;
  orientation: string;
  calculation_valid: boolean;
  floor_area_m2: number;
  volume_m3: number;
  glazing_ratio_pct: number;
  effective_u_window: number;
  effective_u_wall: number;
  effective_g_value: number;
  effective_g_winter: number;
  effective_heat_recovery_pct: number;
  effective_lighting_w_m2: number;
  air_change_rate_h: number;
  occupancy_persons: number;
  plan: { x: number; y: number; w: number; h: number };
  metrics: ZoneMetrics;
  qa_level: "normal" | "medium" | "high";
  issues: QAIssue[];
}

export interface ScenarioSummary {
  total_area_m2: number;
  zone_count: number;
  invalid_zone_count: number;
  peak_heating_kw: number;
  peak_heating_w_m2: number;
  peak_cooling_kw: number;
  peak_cooling_w_m2: number;
  annual_heating_kwh: number;
  annual_heating_kwh_m2: number;
  annual_gross_final_energy_kwh: number;
  annual_gross_final_energy_kwh_m2: number;
  pv_kwp: number;
  pv_generation_kwh: number;
  pv_self_consumed_kwh: number;
  pv_self_coverage_pct: number;
  annual_final_energy_kwh: number;
  annual_final_energy_kwh_m2: number;
  annual_co2_tons: number;
  annual_energy_cost_eur: number;
  qa_error_count: number;
  qa_warning_count: number;
  qa_total_issues: number;
}

export interface ScenarioResult {
  scenario: ScenarioParams;
  heating_system_label: string;
  summary: ScenarioSummary;
  zones: ZoneResult[];
  issues: QAIssue[];
}

export interface AnalysisResponse {
  engine: string;
  disclaimer: string;
  climate: Record<string, string | number>;
  tariffs: {
    gas_boiler_eur_kwh: number;
    district_heating_eur_kwh: number;
    electricity_eur_kwh: number;
  };
  qa_thresholds: Record<string, number>;
  column_mapping: Record<string, string> | null;
  input_zones: ZoneInput[];
  baseline: ScenarioResult;
  variant: ScenarioResult;
  deltas: {
    peak_heating_pct: number;
    peak_cooling_pct: number;
    annual_heating_pct: number;
    annual_gross_final_energy_pct: number;
    annual_final_energy_pct: number;
    annual_co2_pct: number;
    annual_cost_savings_eur: number;
    annual_co2_savings_tons: number;
  };
}

export type HeatmapMode = "heating" | "cooling" | "energy" | "qa";
