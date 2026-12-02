"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Building2,
  Upload,
  Download,
  Printer,
  Sparkles,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Snowflake,
  Zap,
  Leaf,
  Table2,
  Sliders,
  ShieldAlert,
} from "lucide-react";
import type {
  AnalysisResponse,
  HeatmapMode,
  ScenarioParams,
  ZoneInput,
} from "@/types/building";
import { FloorPlanHeatmap } from "./FloorPlanHeatmap";
import { ZoneInspector } from "./ZoneInspector";
import { ScenarioSimulator } from "./ScenarioSimulator";
import { AiAssistantDrawer } from "./AiAssistantDrawer";
import { trackEvent } from "./PostHogProvider";

const DEFAULT_BASELINE: ScenarioParams = {
  heating_system: "gas_boiler",
  heat_pump_cop: 3.8,
  heat_recovery_override: null,
  window_u_target: null,
  g_value_target: null,
  lighting_w_m2_target: null,
  pv_roof_area_m2: 0,
  cooling_eer: 3.2,
};

const DEFAULT_VARIANT: ScenarioParams = {
  heating_system: "heat_pump",
  heat_pump_cop: 4.0,
  heat_recovery_override: 0.78,
  window_u_target: 0.85,
  g_value_target: 0.30,
  lighting_w_m2_target: 7.5,
  pv_roof_area_m2: 260,
  cooling_eer: 3.2,
};

export function CesWorkbench() {
  const [analysis, setAnalysis] = useState<AnalysisResponse | null>(null);
  const [zones, setZones] = useState<ZoneInput[]>([]);
  const [variantParams, setVariantParams] = useState<ScenarioParams>(DEFAULT_VARIANT);
  const [activeView, setActiveView] = useState<"baseline" | "variant">("baseline");
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>("heating");
  const [selectedZoneId, setSelectedZoneId] = useState<string>("Z04");
  const [activeTab, setActiveTab] = useState<"simulator" | "schedule" | "qa">("simulator");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const [isCustomLayout, setIsCustomLayout] = useState(false);
  const [uploadBanner, setUploadBanner] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const recalculate = useCallback(
    async (
      nextZones: ZoneInput[] | null,
      nextVariant: ScenarioParams,
      csvText?: string
    ) => {
      setIsCalculating(true);
      setErrorMsg(null);
      try {
        const isLocalhost =
          typeof window !== "undefined" &&
          (window.location.hostname === "localhost" ||
            window.location.hostname === "127.0.0.1");
        const endpoint = isLocalhost ? "/api/calculate" : "/api/py_calculate";
        const resp = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            zones: csvText ? undefined : nextZones,
            csv_text: csvText,
            baseline: DEFAULT_BASELINE,
            variant: nextVariant,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || "Calculation failed");
        }
        setAnalysis(data as AnalysisResponse);
        setZones(data.input_zones);
        if (csvText) {
          setIsCustomLayout(true);
          if (data.input_zones?.[0]?.zone_id) {
            setSelectedZoneId(data.input_zones[0].zone_id);
          }
          const mappedCount = data.column_mapping
            ? Object.keys(data.column_mapping).length
            : 0;
          const invCount = data.baseline?.summary?.invalid_zone_count ?? 0;
          setUploadBanner(
            `Imported ${data.input_zones.length} zones via Python CSV parser (${mappedCount} columns mapped${
              invCount > 0 ? `, ${invCount} zone(s) flagged with invalid inputs` : ""
            }).`
          );
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Failed to run Python engine");
      } finally {
        setIsCalculating(false);
      }
    },
    []
  );

  // Initial load from Python engine
  useEffect(() => {
    recalculate(null, DEFAULT_VARIANT);
  }, [recalculate]);

  function handleVariantChange(next: ScenarioParams) {
    setVariantParams(next);
    trackEvent("ces_variant_updated", {
      heating_system: next.heating_system,
      pv_roof_area_m2: next.pv_roof_area_m2,
      window_u_target: next.window_u_target,
      g_value_target: next.g_value_target,
    });
    recalculate(zones.length > 0 ? zones : null, next);
  }

  function handleUpdateZoneField(
    zoneId: string,
    field: keyof ZoneInput,
    value: number
  ) {
    const updated = zones.map((z) =>
      z.zone_id === zoneId ? { ...z, [field]: value } : z
    );
    setZones(updated);
    trackEvent("ces_zone_edited", { zone_id: zoneId, field, value });
    recalculate(updated, variantParams);
  }

  function handleResetSample() {
    setIsCustomLayout(false);
    setUploadBanner(null);
    setVariantParams(DEFAULT_VARIANT);
    setSelectedZoneId("Z04");
    trackEvent("ces_sample_reset");
    recalculate(null, DEFAULT_VARIANT);
  }

  function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    trackEvent("ces_csv_uploaded", { file_name: file.name, file_size: file.size });
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      if (text.trim()) {
        recalculate(null, variantParams, text);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  }

  function handleExportCsv() {
    if (!analysis) return;
    const scenario = activeView === "variant" ? analysis.variant : analysis.baseline;
    const sc = scenario.scenario;
    const sum = scenario.summary;

    const metaLines = [
      `# CES Building-Tech & Energy Automation Workbench (${analysis.engine})`,
      `# DISCLAIMER: ${analysis.disclaimer}`,
      `# Active Scenario: ${activeView.toUpperCase()} | Heating: ${scenario.heating_system_label} | COP: ${sc.heat_pump_cop} | Cooling EER: ${sc.cooling_eer} | Min WRG: ${sc.heat_recovery_override !== null ? Math.round(sc.heat_recovery_override * 100) + "%" : "Zone values"} | U_win target: ${sc.window_u_target ?? "Existing"} | Summer g_eff target: ${sc.g_value_target ?? "Unshaded"} | LED target: ${sc.lighting_w_m2_target ?? "Existing"} | PV Area: ${sc.pv_roof_area_m2} m2`,
      `# Building Summary: Valid Area=${sum.total_area_m2} m2 | Peak Heating=${sum.peak_heating_kw} kW (${sum.peak_heating_w_m2} W/m2) | Peak Cooling=${sum.peak_cooling_kw} kW (${sum.peak_cooling_w_m2} W/m2) | Gross Final Energy (Pre-PV)=${sum.annual_gross_final_energy_kwh} kWh/a (${sum.annual_gross_final_energy_kwh_m2} kWh/m2a) | Est. PV Self-Consumed=${sum.pv_self_consumed_kwh} kWh/a | Net Building Final Energy (Post-PV)=${sum.annual_final_energy_kwh} kWh/a (${sum.annual_final_energy_kwh_m2} kWh/m2a) | Est. CO2=${sum.annual_co2_tons} t/a | Est. Cost=EUR ${sum.annual_energy_cost_eur}/a`,
      "",
    ];

    const headers = [
      "zone_id",
      "name",
      "use_type",
      "orientation",
      "calculation_valid",
      "floor_area_m2",
      "glazing_ratio_pct",
      "effective_u_window",
      "effective_g_summer",
      "effective_g_winter",
      "peak_heating_kw",
      "peak_heating_w_m2",
      "peak_cooling_kw",
      "peak_cooling_w_m2",
      "annual_heating_kwh_m2",
      "gross_zone_final_kwh_m2",
      "qa_level",
      "qa_issue_count",
    ];
    const rows = scenario.zones.map((z) =>
      [
        z.zone_id,
        `"${z.name.replace(/"/g, '""')}"`,
        z.use_type,
        z.orientation,
        z.calculation_valid,
        z.floor_area_m2,
        z.glazing_ratio_pct,
        z.effective_u_window,
        z.effective_g_value,
        z.effective_g_winter,
        z.metrics.peak_heating_kw,
        z.metrics.peak_heating_w_m2,
        z.metrics.peak_cooling_kw,
        z.metrics.peak_cooling_w_m2,
        z.metrics.annual_heating_kwh_m2,
        z.metrics.annual_total_kwh_m2,
        z.qa_level,
        z.issues.length,
      ].join(",")
    );
    const blob = new Blob([[...metaLines, headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ces_energy_estimate_${activeView}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    trackEvent("ces_csv_exported", { active_view: activeView });
  }

  if (!analysis) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="rounded-xl border border-slate-200 bg-white px-6 py-5 shadow-sm text-center space-y-2">
          <div className="text-sm font-semibold text-slate-900">
            Initializing Python Building Physics Engine…
          </div>
          {errorMsg && <div className="text-xs text-red-600">{errorMsg}</div>}
        </div>
      </div>
    );
  }

  const activeScenario =
    activeView === "variant" ? analysis.variant : analysis.baseline;
  const s = activeScenario.summary;
  const d = analysis.deltas;
  const selectedZone =
    activeScenario.zones.find((z) => z.zone_id === selectedZoneId) ||
    activeScenario.zones[0];
  const selectedRawZone =
    zones.find((z) => z.zone_id === selectedZone?.zone_id) || zones[0];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Engineering Toolbar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur print:static">
        <div className="mx-auto max-w-[1440px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-lg bg-teal-700 text-white flex items-center justify-center shadow-xs">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight text-slate-900">
                  CES Building-Tech &amp; Energy Automation Workbench
                </h1>
                <span className="hidden sm:inline-flex items-center gap-1 rounded bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-emerald-800">
                  <CheckCircle2 className="h-3 w-3" />
                  {analysis.engine}
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                {analysis.disclaimer}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {/* Baseline vs Variant View Toggle */}
            <div className="inline-flex rounded-lg bg-slate-100 p-0.5 border border-slate-200">
              <button
                onClick={() => setActiveView("baseline")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                  activeView === "baseline"
                    ? "bg-teal-700 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Baseline (As-Is)
              </button>
              <button
                onClick={() => setActiveView("variant")}
                className={`rounded-md px-2.5 py-1 text-xs font-medium cursor-pointer transition-colors ${
                  activeView === "variant"
                    ? "bg-teal-700 text-white shadow-xs"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Optimized Variant (Upgraded)
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.txt"
              onChange={handleCsvUpload}
              className="hidden"
            />
            <button
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Upload className="h-3.5 w-3.5" />
              Upload CSV
            </button>

            <a
              href="/sample_vienna_office.csv"
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              Template
            </a>

            <button
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-teal-700" />
              Export Results
            </button>

            <button
              onClick={() => {
                trackEvent("ces_pdf_printed", { active_view: activeView });
                window.print();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              PDF Report
            </button>

            <button
              onClick={handleResetSample}
              title="Reset to Illustrative Vienna Office Sample"
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setAssistantOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-teal-300" />
              AI Copilot
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-5 space-y-5">
        {uploadBanner && (
          <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900 flex items-center justify-between print:hidden">
            <span>{uploadBanner}</span>
            <button
              onClick={() => setUploadBanner(null)}
              className="text-teal-700 underline cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
        {errorMsg && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs text-red-800">
            {errorMsg}
          </div>
        )}

        {/* Active Scenario Plain-English Explainer Strip */}
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
            activeView === "variant"
              ? "border-teal-200 bg-teal-50/70 text-teal-950"
              : "border-slate-200 bg-white text-slate-700"
          }`}
        >
          <div>
            {activeView === "baseline" ? (
              <>
                <strong className="text-slate-900">Viewing: Baseline (Building As-Is)</strong> —{" "}
                {analysis.baseline.heating_system_label}, existing windows &amp; lighting, no solar shading, no rooftop PV.{" "}
                <button
                  onClick={() => setActiveView("variant")}
                  className="font-semibold text-teal-700 underline cursor-pointer ml-1"
                >
                  Compare with Optimized Variant →
                </button>
              </>
            ) : (
              <>
                <strong className="text-teal-900">Viewing: Optimized Variant (Upgraded Building)</strong> —{" "}
                {analysis.variant.heating_system_label}
                {variantParams.heating_system === "heat_pump"
                  ? ` (COP ${variantParams.heat_pump_cop.toFixed(1)})`
                  : ""}
                {variantParams.heat_recovery_override
                  ? ` · Heat Recovery ≥ ${Math.round(variantParams.heat_recovery_override * 100)}%`
                  : ""}
                {variantParams.window_u_target
                  ? ` · Windows U ≤ ${variantParams.window_u_target.toFixed(2)}`
                  : ""}
                {variantParams.g_value_target
                  ? ` · Sun Shades g ≤ ${variantParams.g_value_target.toFixed(2)}`
                  : ""}
                {variantParams.lighting_w_m2_target
                  ? ` · LED ≤ ${variantParams.lighting_w_m2_target.toFixed(1)} W/m²`
                  : ""}
                {variantParams.pv_roof_area_m2 > 0
                  ? ` · Solar PV ${variantParams.pv_roof_area_m2} m²`
                  : ""}
                .
              </>
            )}
          </div>
          <button
            onClick={() => {
              setActiveTab("simulator");
              document.getElementById("scenario-section")?.scrollIntoView({ behavior: "smooth" });
            }}
            className="shrink-0 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer print:hidden"
          >
            Adjust Upgrades ↓
          </button>
        </div>

        {/* Top KPI Ribbon */}
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <KpiCard
            label="Peak Heating Load"
            value={`${s.peak_heating_kw} kW`}
            sub={`${s.peak_heating_w_m2} W/m²`}
            delta={activeView === "variant" ? `${d.peak_heating_pct}% vs Base` : undefined}
            icon={<Flame className="h-4 w-4 text-orange-500" />}
          />
          <KpiCard
            label="Peak Cooling Load"
            value={`${s.peak_cooling_kw} kW`}
            sub={`${s.peak_cooling_w_m2} W/m²`}
            delta={activeView === "variant" ? `${d.peak_cooling_pct}% vs Base` : undefined}
            icon={<Snowflake className="h-4 w-4 text-sky-500" />}
          />
          <KpiCard
            label="Annual Heating"
            value={`${s.annual_heating_kwh_m2}`}
            sub={`kWh/m²a (${Math.round(s.annual_heating_kwh / 1000)} MWh)`}
            delta={activeView === "variant" ? `${d.annual_heating_pct}% vs Base` : undefined}
            icon={<Flame className="h-4 w-4 text-amber-500" />}
          />
          <KpiCard
            label="Net Energy (Post-PV)"
            value={`${s.annual_final_energy_kwh_m2}`}
            sub={`Gross ${s.annual_gross_final_energy_kwh_m2} · PV ${s.pv_self_coverage_pct}%`}
            delta={activeView === "variant" ? `${d.annual_final_energy_pct}% vs Base` : undefined}
            icon={<Zap className="h-4 w-4 text-teal-600" />}
          />
          <KpiCard
            label="Est. Annual CO₂"
            value={`${s.annual_co2_tons} t`}
            sub={`€${s.annual_energy_cost_eur.toLocaleString()}/yr`}
            delta={activeView === "variant" ? `${d.annual_co2_pct}% vs Base` : undefined}
            icon={<Leaf className="h-4 w-4 text-emerald-600" />}
          />
          <KpiCard
            label="QA Screening"
            value={`${s.qa_total_issues} Issues`}
            sub={`${s.qa_error_count} error · ${s.qa_warning_count} warn`}
            icon={
              <AlertTriangle
                className={`h-4 w-4 ${
                  s.qa_error_count > 0 ? "text-red-600" : "text-emerald-600"
                }`}
              />
            }
            alert={s.qa_error_count > 0}
          />
        </section>

        {/* Hero Engineering View: Interactive 2D Floor Plan Heatmap + Zone Inspector */}
        <section className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch print:block">
          <div className="xl:col-span-8">
            <FloorPlanHeatmap
              zones={activeScenario.zones}
              baselineZones={analysis.baseline.zones}
              heatmapMode={heatmapMode}
              onHeatmapModeChange={(mode) => {
                setHeatmapMode(mode);
                trackEvent("ces_heatmap_changed", { mode, active_view: activeView });
              }}
              selectedZoneId={selectedZone?.zone_id || ""}
              onSelectZone={(id) => {
                setSelectedZoneId(id);
                trackEvent("ces_zone_selected", { zone_id: id, active_view: activeView });
              }}
              activeView={activeView}
              isCustomLayout={isCustomLayout}
            />
          </div>
          <div className="xl:col-span-4 print:hidden">
            <ZoneInspector
              zone={selectedZone}
              baselineZone={analysis.baseline.zones.find((z) => z.zone_id === selectedZone?.zone_id)}
              rawZone={selectedRawZone}
              activeView={activeView}
              variantParams={variantParams}
              onUpdateZoneField={handleUpdateZoneField}
            />
          </div>
        </section>

        {/* Secondary Interactive Tabs (hidden in print; replaced by full Print Report below) */}
        <section id="scenario-section" className="space-y-4 print:hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200">
            <TabButton
              active={activeTab === "simulator"}
              onClick={() => setActiveTab("simulator")}
              icon={<Sliders className="h-3.5 w-3.5" />}
              label="Scenario Simulator & Formulas"
            />
            <TabButton
              active={activeTab === "schedule"}
              onClick={() => setActiveTab("schedule")}
              icon={<Table2 className="h-3.5 w-3.5" />}
              label={`Zone Schedule (${activeScenario.zones.length} Zones)`}
            />
            <TabButton
              active={activeTab === "qa"}
              onClick={() => setActiveTab("qa")}
              icon={<ShieldAlert className="h-3.5 w-3.5" />}
              label={`QA Validation Log (${activeScenario.issues.length})`}
            />
          </div>

          {activeTab === "simulator" && (
            <ScenarioSimulator
              analysis={analysis}
              variantParams={variantParams}
              onChangeVariant={handleVariantChange}
              isCalculating={isCalculating}
            />
          )}

          {activeTab === "schedule" && (
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-3 py-2.5">Zone</th>
                    <th className="px-3 py-2.5">Orient.</th>
                    <th className="px-3 py-2.5 text-right">Area (m²)</th>
                    <th className="px-3 py-2.5 text-right">Glazing</th>
                    <th className="px-3 py-2.5 text-right">U_win</th>
                    <th className="px-3 py-2.5 text-right">WRG</th>
                    <th className="px-3 py-2.5 text-right">Heat (kW)</th>
                    <th className="px-3 py-2.5 text-right">Cool (kW)</th>
                    <th className="px-3 py-2.5 text-right">Gross Energy (kWh/m²a)</th>
                    <th className="px-3 py-2.5 text-center">QA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeScenario.zones.map((z) => (
                    <tr
                      key={z.zone_id}
                      onClick={() => setSelectedZoneId(z.zone_id)}
                      className={`cursor-pointer hover:bg-teal-50/40 ${
                        z.zone_id === selectedZone?.zone_id ? "bg-teal-50/70" : ""
                      }`}
                    >
                      <td className="px-3 py-2 font-medium text-slate-900">
                        <span className="font-mono text-slate-400 mr-1.5">{z.zone_id}</span>
                        {z.name}
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">{z.orientation}</td>
                      <td className="px-3 py-2 text-right font-mono">{z.floor_area_m2}</td>
                      <td className="px-3 py-2 text-right font-mono">{z.glazing_ratio_pct}%</td>
                      <td className="px-3 py-2 text-right font-mono">{z.effective_u_window}</td>
                      <td className="px-3 py-2 text-right font-mono">{z.effective_heat_recovery_pct}%</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-orange-700">
                        {z.calculation_valid ? z.metrics.peak_heating_kw : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold text-sky-700">
                        {z.calculation_valid ? z.metrics.peak_cooling_kw : "—"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">
                        {z.calculation_valid ? z.metrics.annual_total_kwh_m2 : "—"}
                      </td>
                      <td className="px-3 py-2 text-center">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            z.qa_level === "high"
                              ? "bg-red-100 text-red-800"
                              : z.qa_level === "medium"
                              ? "bg-amber-100 text-amber-800"
                              : "bg-emerald-100 text-emerald-800"
                          }`}
                        >
                          {z.issues.length === 0 ? "QA Pass" : `${z.issues.length}`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {activeTab === "qa" && (
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm divide-y divide-slate-100">
              {activeScenario.issues.length === 0 ? (
                <div className="p-6 text-center text-xs text-emerald-800">
                  QA Pass: zero screening issues detected in the {activeView} scenario.
                </div>
              ) : (
                activeScenario.issues.map((issue, i) => (
                  <div
                    key={`${issue.zone_id}-${issue.code}-${i}`}
                    onClick={() => {
                      setSelectedZoneId(issue.zone_id);
                      setHeatmapMode("qa");
                    }}
                    className="p-3.5 hover:bg-slate-50 cursor-pointer flex items-start justify-between gap-4"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            issue.severity === "error"
                              ? "bg-red-100 text-red-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {issue.severity}
                        </span>
                        <span className="font-mono font-semibold text-slate-900">
                          {issue.zone_id} · {issue.zone_name}
                        </span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {issue.code}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700">{issue.message}</p>
                      <p className="text-[11px] text-teal-800">
                        Recommendation: {issue.recommendation}
                      </p>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-slate-500 underline">
                      Locate on plan
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </section>

        {/* Dedicated Print / PDF Complete Engineering Report Section */}
        <section className="hidden print:block space-y-4 pt-2 text-xs">
          <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-[11px] font-medium text-amber-950">
            <strong>Estimation Notice:</strong> {analysis.disclaimer}
          </div>

          <div className="rounded border border-slate-300 p-3">
            <h2 className="text-sm font-bold text-slate-900 mb-2">
              Scenario Comparison — Baseline vs. Optimized Variant
            </h2>
            <table className="w-full text-left text-[11px] border-collapse">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-1">Metric</th>
                  <th className="py-1 text-right">Baseline ({analysis.baseline.heating_system_label})</th>
                  <th className="py-1 text-right">Optimized Variant ({analysis.variant.heating_system_label})</th>
                  <th className="py-1 text-right">Delta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono">
                <tr>
                  <td className="py-1 font-sans">Peak Heating Load</td>
                  <td className="py-1 text-right">{analysis.baseline.summary.peak_heating_kw} kW</td>
                  <td className="py-1 text-right">{analysis.variant.summary.peak_heating_kw} kW</td>
                  <td className="py-1 text-right">{d.peak_heating_pct}%</td>
                </tr>
                <tr>
                  <td className="py-1 font-sans">Peak Cooling Load</td>
                  <td className="py-1 text-right">{analysis.baseline.summary.peak_cooling_kw} kW</td>
                  <td className="py-1 text-right">{analysis.variant.summary.peak_cooling_kw} kW</td>
                  <td className="py-1 text-right">{d.peak_cooling_pct}%</td>
                </tr>
                <tr>
                  <td className="py-1 font-sans">Gross Final Energy (Pre-PV)</td>
                  <td className="py-1 text-right">{analysis.baseline.summary.annual_gross_final_energy_kwh_m2} kWh/m²a</td>
                  <td className="py-1 text-right">{analysis.variant.summary.annual_gross_final_energy_kwh_m2} kWh/m²a</td>
                  <td className="py-1 text-right">{d.annual_gross_final_energy_pct}%</td>
                </tr>
                <tr>
                  <td className="py-1 font-sans">Net Building Final Energy (Post-PV)</td>
                  <td className="py-1 text-right">{analysis.baseline.summary.annual_final_energy_kwh_m2} kWh/m²a</td>
                  <td className="py-1 text-right">{analysis.variant.summary.annual_final_energy_kwh_m2} kWh/m²a</td>
                  <td className="py-1 text-right">{d.annual_final_energy_pct}%</td>
                </tr>
                <tr>
                  <td className="py-1 font-sans">Est. Annual CO₂ / Cost</td>
                  <td className="py-1 text-right">{analysis.baseline.summary.annual_co2_tons} t / €{analysis.baseline.summary.annual_energy_cost_eur.toLocaleString()}</td>
                  <td className="py-1 text-right">{analysis.variant.summary.annual_co2_tons} t / €{analysis.variant.summary.annual_energy_cost_eur.toLocaleString()}</td>
                  <td className="py-1 text-right">{d.annual_co2_pct}% / −€{d.annual_cost_savings_eur.toLocaleString()}</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded border border-slate-300 p-3">
            <h2 className="text-sm font-bold text-slate-900 mb-2">
              Zone Breakdown ({activeView.toUpperCase()} — Gross Pre-PV Zone Energy)
            </h2>
            <table className="w-full text-left text-[10px] border-collapse">
              <thead>
                <tr className="border-b border-slate-300">
                  <th className="py-1">Zone</th>
                  <th className="py-1 text-right">Area (m²)</th>
                  <th className="py-1 text-right">U_win</th>
                  <th className="py-1 text-right">WRG</th>
                  <th className="py-1 text-right">Heat (kW)</th>
                  <th className="py-1 text-right">Cool (kW)</th>
                  <th className="py-1 text-right">Gross (kWh/m²a)</th>
                  <th className="py-1 text-center">QA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 font-mono">
                {activeScenario.zones.map((z) => (
                  <tr key={z.zone_id}>
                    <td className="py-1 font-sans">{z.zone_id} {z.name}</td>
                    <td className="py-1 text-right">{z.floor_area_m2}</td>
                    <td className="py-1 text-right">{z.effective_u_window}</td>
                    <td className="py-1 text-right">{z.effective_heat_recovery_pct}%</td>
                    <td className="py-1 text-right">{z.metrics.peak_heating_kw}</td>
                    <td className="py-1 text-right">{z.metrics.peak_cooling_kw}</td>
                    <td className="py-1 text-right">{z.metrics.annual_total_kwh_m2}</td>
                    <td className="py-1 text-center">{z.issues.length === 0 ? "QA Pass" : z.issues.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="rounded border border-slate-300 p-3 space-y-1">
            <h2 className="text-sm font-bold text-slate-900">
              QA Screening Findings ({activeScenario.issues.length}) &amp; Key Assumptions
            </h2>
            {activeScenario.issues.map((iss, idx) => (
              <p key={idx} className="text-[10px]">
                <strong>[{iss.severity.toUpperCase()} · {iss.zone_id}]</strong> {iss.message} — <em>{iss.recommendation}</em>
              </p>
            ))}
            <p className="pt-2 border-t border-slate-200 text-[10px] text-slate-600">
              Assumptions: Vienna (−11°C winter, 33°C summer, 3,300 Kd); Solar storage 0.80, Office diversity 0.85; Cooling EER Base {analysis.baseline.scenario.cooling_eer.toFixed(1)} / Var {analysis.variant.scenario.cooling_eer.toFixed(1)}; Tariffs Gas €{analysis.tariffs.gas_boiler_eur_kwh.toFixed(2)}, Fernwärme €{analysis.tariffs.district_heating_eur_kwh.toFixed(2)}, Elec €{analysis.tariffs.electricity_eur_kwh.toFixed(2)}/kWh; Est. PV self-consumption 75% (capped at 85% demand).
            </p>
          </div>
        </section>

        <footer className="border-t border-slate-200 pt-4 pb-6 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>
            Early-Stage Engineering Automation Prototype · Deterministic Python Engine + Next.js
          </span>
          <span className="font-mono">
            Ali Ayadi, MSc · Vienna
          </span>
        </footer>
      </main>

      <AiAssistantDrawer
        open={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        analysis={analysis}
        activeView={activeView}
        selectedZoneId={selectedZone?.zone_id || ""}
        heatmapMode={heatmapMode}
        isCustomCsv={isCustomLayout}
      />
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  delta,
  icon,
  alert = false,
}: {
  label: string;
  value: string;
  sub: string;
  delta?: string;
  icon: React.ReactNode;
  alert?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3.5 shadow-xs bg-white ${
        alert ? "border-red-200 bg-red-50/30" : "border-slate-200"
      }`}
    >
      <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1 text-lg font-bold font-mono text-slate-900 tracking-tight">
        {value}
      </div>
      <div className="mt-0.5 flex items-center justify-between gap-1 text-[11px] text-slate-500">
        <span className="truncate">{sub}</span>
        {delta && (
          <span className="shrink-0 rounded bg-emerald-50 px-1 py-0.5 text-[10px] font-mono font-semibold text-emerald-700">
            {delta}
          </span>
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
        active
          ? "border-teal-700 text-teal-900"
          : "border-transparent text-slate-500 hover:text-slate-800"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}
