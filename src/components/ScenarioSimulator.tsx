"use client";

import React, { useState } from "react";
import { Sliders, ChevronDown, ChevronUp, Calculator, Sun, Thermometer } from "lucide-react";
import type { AnalysisResponse, ScenarioParams } from "@/types/building";

interface ScenarioSimulatorProps {
  analysis: AnalysisResponse;
  variantParams: ScenarioParams;
  onChangeVariant: (next: ScenarioParams) => void;
  isCalculating: boolean;
}

export function ScenarioSimulator({
  analysis,
  variantParams,
  onChangeVariant,
  isCalculating,
}: ScenarioSimulatorProps) {
  const [showFormulas, setShowFormulas] = useState(false);

  const b = analysis.baseline.summary;
  const v = analysis.variant.summary;
  const d = analysis.deltas;

  const comparisonRows = [
    {
      label: "Peak Heating Load",
      unit: "kW",
      base: b.peak_heating_kw,
      variant: v.peak_heating_kw,
      delta: d.peak_heating_pct,
      color: "bg-orange-500",
    },
    {
      label: "Peak Cooling Load",
      unit: "kW",
      base: b.peak_cooling_kw,
      variant: v.peak_cooling_kw,
      delta: d.peak_cooling_pct,
      color: "bg-sky-500",
    },
    {
      label: "Annual Heating Demand",
      unit: "kWh/m²a",
      base: b.annual_heating_kwh_m2,
      variant: v.annual_heating_kwh_m2,
      delta: d.annual_heating_pct,
      color: "bg-amber-500",
    },
    {
      label: "Gross Final Energy (Pre-PV)",
      unit: "kWh/m²a",
      base: b.annual_gross_final_energy_kwh_m2,
      variant: v.annual_gross_final_energy_kwh_m2,
      delta: d.annual_gross_final_energy_pct,
      color: "bg-indigo-500",
    },
    {
      label: "Net Building Final Energy (Post-PV)",
      unit: "kWh/m²a",
      base: b.annual_final_energy_kwh_m2,
      variant: v.annual_final_energy_kwh_m2,
      delta: d.annual_final_energy_pct,
      color: "bg-teal-600",
    },
    {
      label: "Estimated Annual CO₂",
      unit: "t CO₂/a",
      base: b.annual_co2_tons,
      variant: v.annual_co2_tons,
      delta: d.annual_co2_pct,
      color: "bg-emerald-600",
    },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Engineering Upgrade Controls */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2">
              <Sliders className="h-4 w-4 text-teal-700" />
              <h3 className="text-sm font-semibold text-slate-900">
                Optimized Variant Controls
              </h3>
            </div>
            {isCalculating && (
              <span className="text-[11px] font-mono text-teal-700 animate-pulse">
                Recalculating in Python…
              </span>
            )}
          </div>

          {/* Heating System */}
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Heating Generator System
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "gas_boiler", label: "Gas Boiler" },
                  { id: "district_heating", label: "Fernwärme" },
                  { id: "heat_pump", label: "Heat Pump" },
                ] as const
              ).map((sys) => (
                <button
                  key={sys.id}
                  onClick={() =>
                    onChangeVariant({ ...variantParams, heating_system: sys.id })
                  }
                  className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                    variantParams.heating_system === sys.id
                      ? "border-teal-600 bg-teal-50 text-teal-900"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {sys.label}
                </button>
              ))}
            </div>
          </div>

          {variantParams.heating_system === "heat_pump" && (
            <div>
              <div className="flex justify-between text-xs mb-1">
                <span className="text-slate-600">Heat Pump Seasonal COP</span>
                <span className="font-mono font-semibold text-slate-900">
                  {variantParams.heat_pump_cop.toFixed(1)}
                </span>
              </div>
              <input
                type="range"
                min={2.8}
                max={5.0}
                step={0.1}
                value={variantParams.heat_pump_cop}
                onChange={(e) =>
                  onChangeVariant({
                    ...variantParams,
                    heat_pump_cop: parseFloat(e.target.value),
                  })
                }
                className="w-full accent-teal-700"
              />
            </div>
          )}

          {/* Cooling EER (Explicit Control - F-07) */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">
                Cooling Seasonal EER (Baseline: {analysis.baseline.scenario.cooling_eer.toFixed(1)})
              </span>
              <span className="font-mono font-semibold text-slate-900">
                {variantParams.cooling_eer.toFixed(1)}
              </span>
            </div>
            <input
              type="range"
              min={2.5}
              max={5.0}
              step={0.1}
              value={variantParams.cooling_eer}
              onChange={(e) =>
                onChangeVariant({
                  ...variantParams,
                  cooling_eer: parseFloat(e.target.value),
                })
              }
              className="w-full accent-teal-700"
            />
          </div>

          {/* Heat Recovery */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Minimum AHU Heat Recovery (η_WRG)</span>
              <span className="font-mono font-semibold text-slate-900">
                {Math.round((variantParams.heat_recovery_override ?? 0) * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.85}
              step={0.05}
              value={variantParams.heat_recovery_override ?? 0}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                onChangeVariant({
                  ...variantParams,
                  heat_recovery_override: val === 0 ? null : val,
                });
              }}
              className="w-full accent-teal-700"
            />
          </div>

          {/* Window U-Value Cap */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Glazing Upgrade Target (U_window)</span>
              <span className="font-mono font-semibold text-slate-900">
                {variantParams.window_u_target
                  ? `≤ ${variantParams.window_u_target.toFixed(2)} W/m²K`
                  : "Existing"}
              </span>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.5}
              step={0.05}
              value={variantParams.window_u_target ?? 1.5}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                onChangeVariant({
                  ...variantParams,
                  window_u_target: val >= 1.5 ? null : val,
                });
              }}
              className="w-full accent-teal-700"
            />
          </div>

          {/* Solar Shading g-value (Summer External Automated Blinds) */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">Summer External Shading (g_eff)</span>
              <span className="font-mono font-semibold text-slate-900">
                {variantParams.g_value_target
                  ? `≤ ${variantParams.g_value_target.toFixed(2)}`
                  : "Unshaded"}
              </span>
            </div>
            <input
              type="range"
              min={0.22}
              max={0.64}
              step={0.02}
              value={variantParams.g_value_target ?? 0.64}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                onChangeVariant({
                  ...variantParams,
                  g_value_target: val >= 0.64 ? null : val,
                });
              }}
              className="w-full accent-teal-700"
            />
          </div>

          {/* LED Lighting Retrofit */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600">LED Lighting Retrofit Target</span>
              <span className="font-mono font-semibold text-slate-900">
                {variantParams.lighting_w_m2_target
                  ? `≤ ${variantParams.lighting_w_m2_target.toFixed(1)} W/m²`
                  : "Existing"}
              </span>
            </div>
            <input
              type="range"
              min={6.0}
              max={14.0}
              step={0.5}
              value={variantParams.lighting_w_m2_target ?? 14.0}
              onChange={(e) => {
                const val = parseFloat(e.target.value);
                onChangeVariant({
                  ...variantParams,
                  lighting_w_m2_target: val >= 14.0 ? null : val,
                });
              }}
              className="w-full accent-teal-700"
            />
          </div>

          {/* Rooftop PV */}
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-slate-600 flex items-center gap-1">
                <Sun className="h-3.5 w-3.5 text-amber-500" />
                Est. Rooftop PV Area (1,050 kWh/kWp·a)
              </span>
              <span className="font-mono font-semibold text-slate-900">
                {variantParams.pv_roof_area_m2} m² ({v.pv_kwp} kWp)
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={500}
              step={20}
              value={variantParams.pv_roof_area_m2}
              onChange={(e) =>
                onChangeVariant({
                  ...variantParams,
                  pv_roof_area_m2: parseInt(e.target.value, 10),
                })
              }
              className="w-full accent-teal-700"
            />
          </div>
        </div>

        {/* Right: Baseline vs. Variant Comparison Bars */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-4 shadow-sm flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Baseline vs. Optimized Variant Comparison
                </h3>
                <p className="text-xs text-slate-500">
                  Baseline ({analysis.baseline.heating_system_label}, EER {analysis.baseline.scenario.cooling_eer.toFixed(1)}) vs. Variant (
                  {analysis.variant.heating_system_label}, EER {analysis.variant.scenario.cooling_eer.toFixed(1)})
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">Est. Annual Cost Savings</div>
                <div className="text-base font-bold font-mono text-emerald-700">
                  €{d.annual_cost_savings_eur.toLocaleString()} / yr
                </div>
              </div>
            </div>

            <div className="flex items-center gap-4 text-[11px] text-slate-600 mb-3 bg-slate-50 rounded-lg px-3 py-1.5 border border-slate-200/70">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm bg-slate-400" />
                <strong>Top grey bar</strong> = Baseline (Before)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-4 rounded-sm bg-teal-600" />
                <strong>Bottom colored bar</strong> = Optimized Variant (After)
              </span>
            </div>

            <div className="space-y-3.5">
              {comparisonRows.map((row) => {
                const maxVal = Math.max(row.base, row.variant, 1);
                const basePct = (row.base / maxVal) * 100;
                const varPct = (row.variant / maxVal) * 100;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700">{row.label}</span>
                      <div className="flex items-center gap-2 font-mono">
                        <span className="text-slate-500">
                          {row.base} {row.unit}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-slate-900">
                          {row.variant} {row.unit}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            row.delta <= 0
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-red-50 text-red-700"
                          }`}
                        >
                          {row.delta > 0 ? `+${row.delta}%` : `${row.delta}%`}
                        </span>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="w-12 text-[10px] font-mono text-slate-400">Before</span>
                        <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-slate-400 transition-all duration-300"
                            style={{ width: `${basePct}%` }}
                          />
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="w-12 text-[10px] font-mono font-semibold text-slate-700">After</span>
                        <div className="flex-1 h-2.5 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${row.color} transition-all duration-300`}
                            style={{ width: `${varPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Transparent Energy Balance Reconciliation (F-06 & F-13) */}
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-lg bg-slate-50 p-3 border border-slate-200/80 text-xs">
            <div>
              <span className="text-slate-500 block">Gross Zone Sum</span>
              <span className="font-mono font-semibold text-slate-900">
                {Math.round(v.annual_gross_final_energy_kwh / 1000).toLocaleString()} MWh/a
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Est. PV Self-Consumed</span>
              <span className="font-mono font-semibold text-amber-700">
                −{Math.round(v.pv_self_consumed_kwh / 1000).toLocaleString()} MWh/a ({v.pv_self_coverage_pct}%)
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Net Building Energy</span>
              <span className="font-mono font-semibold text-teal-800">
                {Math.round(v.annual_final_energy_kwh / 1000).toLocaleString()} MWh/a
              </span>
            </div>
            <div>
              <span className="text-slate-500 block">Est. CO₂ Avoided</span>
              <span className="font-mono font-semibold text-emerald-700">
                {d.annual_co2_savings_tons} t CO₂/a
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Auditable Formulas & Assumptions Drawer */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <button
          onClick={() => setShowFormulas((prev) => !prev)}
          className="w-full flex items-center justify-between px-4 py-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <Calculator className="h-4 w-4 text-teal-700" />
            <span className="text-xs font-semibold text-slate-900">
              Show Calculation Formulas, Tariffs &amp; Early-Stage Assumptions
            </span>
          </div>
          {showFormulas ? (
            <ChevronUp className="h-4 w-4 text-slate-500" />
          ) : (
            <ChevronDown className="h-4 w-4 text-slate-500" />
          )}
        </button>

        {showFormulas && (
          <div className="border-t border-slate-200 px-4 py-3 space-y-3 text-xs text-slate-700 bg-slate-50/50">
            <div className="rounded-md border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] font-medium text-amber-950">
              {analysis.disclaimer}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="font-sans text-xs font-semibold text-slate-900 mb-1 flex items-center gap-1.5">
                  <Thermometer className="h-3.5 w-3.5 text-teal-700" />
                  Deterministic Python Equations (engine/building_engine.py)
                </div>
                <p>H_T = A_wall · U_wall + A_win · U_win + 0.08 · A_floor [W/K]</p>
                <p>H_V = 0.34 · n · V · (1 - η_WRG) [W/K]</p>
                <p>Φ_HL = (H_T + H_V) · (20°C - (-11°C)) [W]</p>
                <p>Φ_CL = Q_sol · 0.80 + (Q_light + Q_equip + 85·N_occ) · f_div + Q_cond [W]</p>
                <p>Q_h = max(0, (H_T + H_V) · 3300 Kd · 24/1000 - Q_gains_winter) [kWh/a]</p>
                <p>Net Final Energy = Gross Zone Sum − Est. PV Self-Consumed [kWh/a]</p>
              </div>
              <div className="space-y-1 text-[11px]">
                <div className="text-xs font-semibold text-slate-900 mb-1">
                  Transparent Model Assumptions (Early-Stage Estimates)
                </div>
                <p>• <strong>Climate (Vienna):</strong> Winter −11°C, Summer 33°C, HDD 3,300 Kd, 2,500 office hrs/yr.</p>
                <p>• <strong>Seasonal Shading:</strong> External blinds (g_eff) apply to summer cooling only; winter passive gains use unshaded glazing g-value.</p>
                <p>• <strong>Cooling Factors:</strong> Solar thermal storage factor <strong>0.80</strong> (VDI 2078 / ÖNORM H 6040 medium mass); internal diversity <strong>0.85</strong> (offices) / <strong>1.00</strong> (Server); EER Baseline <strong>{analysis.baseline.scenario.cooling_eer.toFixed(1)}</strong> / Variant <strong>{analysis.variant.scenario.cooling_eer.toFixed(1)}</strong>.</p>
                <p>• <strong>Energy Tariffs:</strong> Gas <strong>€{analysis.tariffs.gas_boiler_eur_kwh.toFixed(2)}/kWh</strong>, District Heating <strong>€{analysis.tariffs.district_heating_eur_kwh.toFixed(2)}/kWh</strong>, Electricity <strong>€{analysis.tariffs.electricity_eur_kwh.toFixed(2)}/kWh</strong>.</p>
                <p>• <strong>CO₂ Factors (OIB-RL 6 2023):</strong> Gas <strong>0.247</strong>, District Heat <strong>0.145</strong>, Electricity <strong>0.227 kg/kWh</strong>.</p>
                <p>• <strong>Estimated PV Self-Consumption:</strong> 1,050 kWh/kWp·a at 0.20 kWp/m²; assumed <strong>75%</strong> daytime self-consumption capped at <strong>85%</strong> of annual electricity demand (estimated, not measured).</p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
