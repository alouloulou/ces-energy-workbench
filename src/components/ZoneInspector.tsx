"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Flame, Snowflake, Zap, SlidersHorizontal, Info } from "lucide-react";
import type { ScenarioParams, ZoneInput, ZoneResult } from "@/types/building";

interface ZoneInspectorProps {
  zone: ZoneResult | undefined;
  baselineZone?: ZoneResult;
  rawZone: ZoneInput | undefined;
  activeView: "baseline" | "variant";
  variantParams: ScenarioParams;
  onUpdateZoneField: (zoneId: string, field: keyof ZoneInput, value: number) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  invalid_data: "Invalid Input",
  missing_data: "Missing Data",
  statutory_reference: "OIB-RL 6 Ref",
  engineering_target: "Eng. Target",
};

export function ZoneInspector({
  zone,
  baselineZone,
  rawZone,
  activeView,
  variantParams,
  onUpdateZoneField,
}: ZoneInspectorProps) {
  if (!zone || !rawZone) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-center justify-center text-xs text-slate-500">
        Select a zone on the 2D floor plan to inspect its properties and Python calculation results.
      </div>
    );
  }

  const m = zone.metrics;

  // Detect active variant constraints overriding raw zone inputs (F-08)
  const activeOverrides: string[] = [];
  if (activeView === "variant") {
    if (variantParams.window_u_target !== null && rawZone.u_window > variantParams.window_u_target) {
      activeOverrides.push(`U_window capped at ${variantParams.window_u_target.toFixed(2)} W/m²K`);
    }
    if (
      variantParams.heat_recovery_override !== null &&
      rawZone.use_type.toLowerCase() !== "server" &&
      rawZone.heat_recovery_eff < variantParams.heat_recovery_override
    ) {
      activeOverrides.push(
        `Heat recovery raised to ${Math.round(variantParams.heat_recovery_override * 100)}%`
      );
    }
    if (
      variantParams.lighting_w_m2_target !== null &&
      rawZone.lighting_w_m2 > variantParams.lighting_w_m2_target
    ) {
      activeOverrides.push(`Lighting capped at ${variantParams.lighting_w_m2_target.toFixed(1)} W/m²`);
    }
    if (variantParams.g_value_target !== null && rawZone.g_value > variantParams.g_value_target) {
      activeOverrides.push(`Summer g_eff shaded to ${variantParams.g_value_target.toFixed(2)}`);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm flex flex-col h-full">
      {/* Header */}
      <div className="border-b border-slate-200 px-4 py-3 flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-slate-900 px-1.5 py-0.5 text-[11px] font-bold font-mono text-white">
              {zone.zone_id}
            </span>
            <h3 className="text-sm font-semibold text-slate-900 leading-tight">
              {zone.name}
            </h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            {zone.use_type} · Facade: <strong>{zone.orientation}</strong> ·{" "}
            <span className="font-mono">{zone.floor_area_m2} m²</span> ({zone.volume_m3} m³)
          </p>
        </div>
        <span
          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            zone.qa_level === "high"
              ? "bg-red-100 text-red-800"
              : zone.qa_level === "medium"
              ? "bg-amber-100 text-amber-800"
              : "bg-emerald-100 text-emerald-800"
          }`}
        >
          {zone.issues.length === 0 ? "QA Pass" : `${zone.issues.length} QA`}
        </span>
      </div>

      {/* Calculated Thermal Metrics */}
      <div className="p-4 space-y-4 flex-1 overflow-y-auto">
        {!zone.calculation_valid && (
          <div className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-xs text-red-900 font-medium">
            Calculation halted for this zone due to invalid physical input(s). Correct errors below to compute thermal loads.
          </div>
        )}

        {/* Plain-English Upgrade Impact Explainer (Variant View) */}
        {activeView === "variant" && zone.calculation_valid && baselineZone?.calculation_valid && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700 leading-relaxed">
            {zone.use_type.toLowerCase() === "server" ? (
              <>
                <strong className="text-slate-900">Why this room is still Red:</strong> Cooling stayed at{" "}
                <strong className="font-mono">{m.peak_cooling_w_m2} W/m²</strong> because this interior server room is driven by continuous IT equipment heat ({rawZone.equipment_w_m2} W/m²), not windows or sunlight — dedicated AC is still required.
              </>
            ) : (
              <>
                <strong className="text-slate-900">Upgrade Impact vs. Baseline:</strong>{" "}
                Heating{" "}
                <span className="font-mono">
                  {baselineZone.metrics.peak_heating_w_m2} → {m.peak_heating_w_m2} W/m²
                </span>{" "}
                · Cooling{" "}
                <span className="font-mono">
                  {baselineZone.metrics.peak_cooling_w_m2} → {m.peak_cooling_w_m2} W/m²
                </span>
                {m.peak_cooling_w_m2 >= 60 && m.peak_cooling_w_m2 <= 100
                  ? " (reduced to medium load — normal summer AC still needed for sun/internal gains)."
                  : "."}
              </>
            )}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <Flame className="h-3 w-3 text-orange-500" />
              Heating
            </div>
            <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {m.peak_heating_kw} kW
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {m.peak_heating_w_m2} W/m²
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <Snowflake className="h-3 w-3 text-sky-500" />
              Cooling
            </div>
            <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {m.peak_cooling_kw} kW
            </div>
            <div className="text-[11px] font-mono text-slate-500">
              {m.peak_cooling_w_m2} W/m²
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center gap-1 text-[11px] text-slate-500">
              <Zap className="h-3 w-3 text-teal-600" />
              Gross Energy
            </div>
            <div className="text-sm font-bold font-mono text-slate-900 mt-0.5">
              {m.annual_total_kwh_m2}
            </div>
            <div className="text-[11px] font-mono text-slate-500">kWh/m²a (pre-PV)</div>
          </div>
        </div>

        {/* Heat Loss & Cooling Split Bars */}
        <div className="space-y-2.5 text-xs">
          <div>
            <div className="flex justify-between text-[11px] text-slate-600 mb-1">
              <span>Heating Split (H_T {m.h_t_w_k} vs H_V {m.h_v_w_k} W/K)</span>
              <span className="font-mono">
                {m.peak_heating_trans_pct}% / {m.peak_heating_vent_pct}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
              <div
                className="bg-orange-500 h-full"
                style={{ width: `${m.peak_heating_trans_pct}%` }}
                title="Transmission Loss"
              />
              <div
                className="bg-amber-300 h-full"
                style={{ width: `${m.peak_heating_vent_pct}%` }}
                title="Ventilation Loss"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-500">Glazing Ratio:</span>
              <span className="font-mono font-semibold text-slate-800">
                {zone.glazing_ratio_pct}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Air Change:</span>
              <span className="font-mono font-semibold text-slate-800">
                {zone.air_change_rate_h} 1/h
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Eff. U_win / U_wall:</span>
              <span className="font-mono font-semibold text-slate-800">
                {zone.effective_u_window} / {zone.effective_u_wall}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Heat Recovery:</span>
              <span className="font-mono font-semibold text-slate-800">
                {zone.effective_heat_recovery_pct}%
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">g_summer / g_winter:</span>
              <span className="font-mono font-semibold text-slate-800">
                {zone.effective_g_value} / {zone.effective_g_winter}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-500">Solar / Internal Cool:</span>
              <span className="font-mono font-semibold text-slate-800">
                {m.cooling_solar_kw} / {m.cooling_internal_kw} kW
              </span>
            </div>
          </div>
        </div>

        {/* Inline Live Zone Parameter Editor */}
        <div className="rounded-lg border border-slate-200 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
            <SlidersHorizontal className="h-3.5 w-3.5 text-teal-700" />
            Live Baseline Zone Input (Recalculates Python)
          </div>

          {activeOverrides.length > 0 && (
            <div className="rounded-md border border-teal-200 bg-teal-50/80 px-2.5 py-2 text-[11px] text-teal-900 flex items-start gap-1.5">
              <Info className="h-3.5 w-3.5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <strong>Active Optimized Variant overrides:</strong>{" "}
                {activeOverrides.join(" · ")}. Switch to <em>Baseline</em> view or relax Scenario Simulator caps to see raw edits take effect.
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <label className="block">
              <span className="text-slate-500">U_window (W/m²K)</span>
              <input
                type="number"
                step="0.05"
                min="0.5"
                max="3.0"
                value={rawZone.u_window}
                onChange={(e) =>
                  onUpdateZoneField(zone.zone_id, "u_window", parseFloat(e.target.value) || 0.8)
                }
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Heat Recovery (0–0.95)</span>
              <input
                type="number"
                step="0.05"
                min="0"
                max="0.95"
                value={rawZone.heat_recovery_eff}
                onChange={(e) =>
                  onUpdateZoneField(
                    zone.zone_id,
                    "heat_recovery_eff",
                    Math.min(0.95, Math.max(0, parseFloat(e.target.value) || 0))
                  )
                }
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Lighting (W/m²)</span>
              <input
                type="number"
                step="0.5"
                min="3"
                max="25"
                value={rawZone.lighting_w_m2}
                onChange={(e) =>
                  onUpdateZoneField(
                    zone.zone_id,
                    "lighting_w_m2",
                    parseFloat(e.target.value) || 8
                  )
                }
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-slate-500">Glazing g-value (0–1)</span>
              <input
                type="number"
                step="0.02"
                min="0.15"
                max="0.85"
                value={rawZone.g_value}
                onChange={(e) =>
                  onUpdateZoneField(
                    zone.zone_id,
                    "g_value",
                    Math.min(0.85, Math.max(0.15, parseFloat(e.target.value) || 0.5))
                  )
                }
                className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 font-mono text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Detected QA Issues */}
        <div className="space-y-2">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Detected QA &amp; Screening Findings
          </div>
          {zone.issues.length === 0 ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              QA Pass: all envelope, ventilation, and screening checks pass for this zone.
            </div>
          ) : (
            <div className="space-y-2">
              {zone.issues.map((issue, idx) => (
                <div
                  key={`${issue.code}-${idx}`}
                  className={`rounded-lg border p-2.5 text-xs ${
                    issue.severity === "error"
                      ? "border-red-200 bg-red-50/70 text-red-950"
                      : "border-amber-200 bg-amber-50/70 text-amber-950"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle
                        className={`h-3.5 w-3.5 shrink-0 ${
                          issue.severity === "error" ? "text-red-600" : "text-amber-600"
                        }`}
                      />
                      <span>{issue.code}</span>
                    </span>
                    {issue.category && (
                      <span className="rounded bg-white/80 px-1.5 py-0.5 text-[10px] font-mono font-normal border border-slate-200/80">
                        {CATEGORY_LABELS[issue.category] || issue.category}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 leading-snug">{issue.message}</p>
                  <p className="mt-1 text-[11px] opacity-85">
                    <strong>Action:</strong> {issue.recommendation}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
