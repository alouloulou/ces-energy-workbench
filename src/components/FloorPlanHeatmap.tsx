"use client";

import React from "react";
import { AlertTriangle, CheckCircle2, Flame, Snowflake, Zap, ShieldAlert, Compass } from "lucide-react";
import type { HeatmapMode, ZoneResult } from "@/types/building";

interface FloorPlanHeatmapProps {
  zones: ZoneResult[];
  baselineZones?: ZoneResult[];
  heatmapMode: HeatmapMode;
  onHeatmapModeChange: (mode: HeatmapMode) => void;
  selectedZoneId: string;
  onSelectZone: (zoneId: string) => void;
  activeView: "baseline" | "variant";
  isCustomLayout?: boolean;
}

type SeverityBand = "normal" | "medium" | "high";

const BAND_STYLES: Record<
  SeverityBand,
  { fill: string; hoverFill: string; stroke: string; text: string; badgeBg: string }
> = {
  normal: {
    fill: "#DCFCE7",
    hoverFill: "#BBF7D0",
    stroke: "#15803D",
    text: "#14532D",
    badgeBg: "#16A34A",
  },
  medium: {
    fill: "#FEF9C3",
    hoverFill: "#FEF08A",
    stroke: "#CA8A04",
    text: "#713F12",
    badgeBg: "#D97706",
  },
  high: {
    fill: "#FEE2E2",
    hoverFill: "#FECACA",
    stroke: "#DC2626",
    text: "#7F1D1D",
    badgeBg: "#DC2626",
  },
};

function getZoneBandAndLabel(zone: ZoneResult, mode: HeatmapMode): {
  band: SeverityBand;
  primaryValue: string;
  secondaryValue: string;
} {
  if (!zone.calculation_valid) {
    return {
      band: "high",
      primaryValue: "INVALID",
      secondaryValue: `${zone.issues.length} Error(s)`,
    };
  }
  if (mode === "heating") {
    const val = zone.metrics.peak_heating_w_m2;
    const band: SeverityBand = val > 65 ? "high" : val >= 40 ? "medium" : "normal";
    return {
      band,
      primaryValue: `${val.toFixed(0)} W/m²`,
      secondaryValue: `${zone.metrics.peak_heating_kw.toFixed(1)} kW`,
    };
  }
  if (mode === "cooling") {
    const val = zone.metrics.peak_cooling_w_m2;
    const band: SeverityBand = val > 100 ? "high" : val >= 60 ? "medium" : "normal";
    return {
      band,
      primaryValue: `${val.toFixed(0)} W/m²`,
      secondaryValue: `${zone.metrics.peak_cooling_kw.toFixed(1)} kW`,
    };
  }
  if (mode === "energy") {
    const val = zone.metrics.annual_total_kwh_m2;
    const band: SeverityBand = val > 140 ? "high" : val >= 85 ? "medium" : "normal";
    return {
      band,
      primaryValue: `${val.toFixed(0)} kWh/m²a`,
      secondaryValue: `Gross ${Math.round(zone.metrics.annual_total_final_kwh / 1000)} MWh/a`,
    };
  }
  // qa mode
  const count = zone.issues.length;
  return {
    band: zone.qa_level,
    primaryValue: count === 0 ? "QA Pass" : `${count} ${count === 1 ? "Issue" : "Issues"}`,
    secondaryValue:
      zone.qa_level === "high"
        ? "Error"
        : zone.qa_level === "medium"
        ? "Warning"
        : "QA Pass",
  };
}

const MODE_META: Record<
  HeatmapMode,
  {
    label: string;
    icon: React.ReactNode;
    legend: { normal: string; medium: string; high: string };
  }
> = {
  heating: {
    label: "Heating Demand",
    icon: <Flame className="h-3.5 w-3.5" />,
    legend: { normal: "< 40 W/m²", medium: "40 – 65 W/m²", high: "> 65 W/m²" },
  },
  cooling: {
    label: "Cooling Demand",
    icon: <Snowflake className="h-3.5 w-3.5" />,
    legend: { normal: "< 60 W/m²", medium: "60 – 100 W/m²", high: "> 100 W/m²" },
  },
  energy: {
    label: "Gross Energy (Pre-PV)",
    icon: <Zap className="h-3.5 w-3.5" />,
    legend: { normal: "< 85 kWh/m²a", medium: "85 – 140 kWh/m²a", high: "> 140 kWh/m²a" },
  },
  qa: {
    label: "QA Validation",
    icon: <ShieldAlert className="h-3.5 w-3.5" />,
    legend: { normal: "0 Issues (Pass)", medium: "Warnings Only", high: "Critical Error(s)" },
  },
};

export function FloorPlanHeatmap({
  zones,
  baselineZones,
  heatmapMode,
  onHeatmapModeChange,
  selectedZoneId,
  onSelectZone,
  activeView,
  isCustomLayout = false,
}: FloorPlanHeatmapProps) {
  const meta = MODE_META[heatmapMode];
  const baselineMap = new Map((baselineZones ?? []).map((b) => [b.zone_id, b]));

  return (
    <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Interactive 2D Building Floor Plan &amp; Heatmap
            </h2>
            <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[11px] font-medium text-teal-800 border border-teal-200">
              {activeView === "variant" ? "Optimized Variant" : "Baseline"} · Python Live
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Click any room/zone to inspect thermal loads, envelope data &amp; OIB-RL 6 QA findings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
          {(["heating", "cooling", "energy", "qa"] as HeatmapMode[]).map((m) => {
            const active = heatmapMode === m;
            return (
              <button
                key={m}
                onClick={() => onHeatmapModeChange(m)}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-white text-slate-900 shadow-sm border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {MODE_META[m].icon}
                {MODE_META[m].label}
              </button>
            );
          })}
        </div>
      </div>

      {/* SVG Architectural Floor Plan */}
      <div className="p-4 bg-slate-50/70">
        <div className="relative overflow-hidden rounded-lg border border-slate-200 bg-white">
          <svg
            viewBox="0 0 1000 615"
            className="w-full h-auto block select-none"
            role="img"
            aria-label="Interactive 2D building floor plan heatmap"
          >
            {/* Subtle architectural blueprint grid */}
            <defs>
              <pattern id="archGrid" width="20" height="20" patternUnits="userSpaceOnUse">
                <path
                  d="M 20 0 L 0 0 0 20"
                  fill="none"
                  stroke="#F1F5F9"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect x="0" y="0" width="1000" height="615" fill="url(#archGrid)" />

            {/* Cardinal orientation labels */}
            <text x="500" y="24" textAnchor="middle" className="fill-slate-400 text-[11px] font-semibold tracking-widest">
              NORTH FACADE (N)
            </text>
            <text x="500" y="586" textAnchor="middle" className="fill-amber-600 text-[11px] font-semibold tracking-widest">
              SOUTH FACADE (S) — HIGH SOLAR EXPOSURE
            </text>
            <text
              x="18"
              y="300"
              textAnchor="middle"
              transform="rotate(-90 18 300)"
              className="fill-slate-400 text-[10px] font-semibold tracking-widest"
            >
              WEST (W)
            </text>
            <text
              x="982"
              y="300"
              textAnchor="middle"
              transform="rotate(90 982 300)"
              className="fill-slate-400 text-[10px] font-semibold tracking-widest"
            >
              EAST (E)
            </text>

            {/* Exterior building shell */}
            <rect
              x="36"
              y="36"
              width="928"
              height="528"
              rx="4"
              fill="#FFFFFF"
              stroke="#334155"
              strokeWidth="3"
            />

            {/* Central Circulation Spine & Elevator Core (for default Vienna Office layout) */}
            {!isCustomLayout && (
              <g>
                <rect
                  x="350"
                  y="240"
                  width="390"
                  height="120"
                  fill="#F8FAFC"
                  stroke="#CBD5E1"
                  strokeWidth="1.5"
                  strokeDasharray="6 4"
                />
                <text
                  x="545"
                  y="296"
                  textAnchor="middle"
                  className="fill-slate-400 text-[11px] font-semibold tracking-wider"
                >
                  CENTRAL CORRIDOR &amp; ELEVATOR / STAIR CORE
                </text>
                <text
                  x="545"
                  y="314"
                  textAnchor="middle"
                  className="fill-slate-400 text-[10px]"
                >
                  Unconditioned Circulation Spine · HVAC Risers
                </text>
              </g>
            )}

            {/* Dynamic Thermal Zones driven by Python calculation results */}
            {zones.map((zone) => {
              const { x, y, w, h } = zone.plan;
              if (w <= 0 || h <= 0) return null;

              const { band, primaryValue, secondaryValue } = getZoneBandAndLabel(zone, heatmapMode);
              const style = BAND_STYLES[band];
              const isSelected = zone.zone_id === selectedZoneId;
              const isCompact = w < 155 || h < 115;

              let deltaTag: string | null = null;
              if (activeView === "variant" && zone.calculation_valid && heatmapMode !== "qa") {
                const baseZ = baselineMap.get(zone.zone_id);
                if (baseZ && baseZ.calculation_valid) {
                  const baseVal =
                    heatmapMode === "heating"
                      ? baseZ.metrics.peak_heating_w_m2
                      : heatmapMode === "cooling"
                      ? baseZ.metrics.peak_cooling_w_m2
                      : baseZ.metrics.annual_total_kwh_m2;
                  const varVal =
                    heatmapMode === "heating"
                      ? zone.metrics.peak_heating_w_m2
                      : heatmapMode === "cooling"
                      ? zone.metrics.peak_cooling_w_m2
                      : zone.metrics.annual_total_kwh_m2;
                  if (baseVal > 0) {
                    const pct = Math.round(((varVal - baseVal) / baseVal) * 100);
                    deltaTag =
                      pct === 0
                        ? `was ${Math.round(baseVal)} (0%)`
                        : `was ${Math.round(baseVal)} (${pct > 0 ? `+${pct}` : pct}%)`;
                  }
                }
              }

              return (
                <g
                  key={zone.zone_id}
                  onClick={() => onSelectZone(zone.zone_id)}
                  className="cursor-pointer transition-opacity group"
                >
                  <rect
                    x={x + 2}
                    y={y + 2}
                    width={Math.max(10, w - 4)}
                    height={Math.max(10, h - 4)}
                    rx="4"
                    fill={style.fill}
                    stroke={isSelected ? "#0F172A" : style.stroke}
                    strokeWidth={isSelected ? 3.2 : 1.5}
                  />

                  {/* Selection inner highlight */}
                  {isSelected && (
                    <rect
                      x={x + 5}
                      y={y + 5}
                      width={Math.max(4, w - 10)}
                      height={Math.max(4, h - 10)}
                      rx="2"
                      fill="none"
                      stroke="#0F766E"
                      strokeWidth="1.5"
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Zone ID Pill */}
                  <rect
                    x={x + 10}
                    y={y + 10}
                    width="34"
                    height="18"
                    rx="4"
                    fill={isSelected ? "#0F172A" : style.badgeBg}
                  />
                  <text
                    x={x + 27}
                    y={y + 22.5}
                    textAnchor="middle"
                    className="fill-white text-[10px] font-bold font-mono"
                  >
                    {zone.zone_id}
                  </text>

                  {/* QA warning dot in top-right corner */}
                  {zone.issues.length > 0 && (
                    <g>
                      <circle
                        cx={x + w - 16}
                        cy={y + 18}
                        r="8"
                        fill={zone.qa_level === "high" ? "#DC2626" : "#D97706"}
                      />
                      <text
                        x={x + w - 16}
                        y={y + 21.5}
                        textAnchor="middle"
                        className="fill-white text-[10px] font-bold"
                      >
                        {zone.issues.length}
                      </text>
                    </g>
                  )}

                  {/* Room Name */}
                  <text
                    x={x + w / 2}
                    y={y + (isCompact ? h * 0.48 : h * 0.44)}
                    textAnchor="middle"
                    fill={style.text}
                    className={`${isCompact ? "text-[10.5px]" : "text-[12.5px]"} font-semibold`}
                  >
                    {zone.name.length > (isCompact ? 16 : 24)
                      ? `${zone.name.slice(0, isCompact ? 15 : 22)}…`
                      : zone.name}
                  </text>

                  {/* Primary Calculated Metric */}
                  <text
                    x={x + w / 2}
                    y={y + (isCompact ? h * 0.69 : h * 0.62)}
                    textAnchor="middle"
                    fill={style.text}
                    className={`${isCompact ? "text-[12px]" : "text-[15px]"} font-bold font-mono`}
                  >
                    {primaryValue}
                  </text>

                  {/* Secondary metric + Baseline delta or Area */}
                  <text
                    x={x + w / 2}
                    y={y + (isCompact ? h * 0.87 : h * 0.78)}
                    textAnchor="middle"
                    fill={style.text}
                    opacity={0.85}
                    className="text-[10px] font-mono"
                  >
                    {deltaTag ? deltaTag : `${secondaryValue} · ${zone.floor_area_m2} m²`}
                  </text>
                </g>
              );
            })}

            {/* Scale Bar & Compass Footer inside SVG */}
            <g transform="translate(40, 594)">
              <line x1="0" y1="6" x2="100" y2="6" stroke="#475569" strokeWidth="2" />
              <line x1="0" y1="2" x2="0" y2="10" stroke="#475569" strokeWidth="2" />
              <line x1="50" y1="3" x2="50" y2="9" stroke="#475569" strokeWidth="1.5" />
              <line x1="100" y1="2" x2="100" y2="10" stroke="#475569" strokeWidth="2" />
              <text x="0" y="18" className="fill-slate-500 text-[9px] font-mono">0 m</text>
              <text x="45" y="18" className="fill-slate-500 text-[9px] font-mono">10 m</text>
              <text x="92" y="18" className="fill-slate-500 text-[9px] font-mono">20 m</text>
            </g>
            <text x="960" y="608" textAnchor="end" className="fill-slate-400 text-[10px] font-mono">
              Total NGF: {zones.reduce((acc, z) => acc + z.floor_area_m2, 0).toLocaleString()} m² · {zones.length} Thermal Zones
            </text>
          </svg>
        </div>

        {/* Dynamic Color Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-medium text-slate-600 flex items-center gap-1">
              <Compass className="h-3.5 w-3.5 text-slate-400" />
              Heatmap Scale ({meta.label}):
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="h-3 w-3 rounded-sm bg-green-200 border border-green-700" />
              <CheckCircle2 className="h-3 w-3 text-green-700" />
              Normal: <strong className="font-mono">{meta.legend.normal}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="h-3 w-3 rounded-sm bg-yellow-100 border border-yellow-600" />
              Medium: <strong className="font-mono">{meta.legend.medium}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-700">
              <span className="h-3 w-3 rounded-sm bg-red-100 border border-red-600" />
              <AlertTriangle className="h-3 w-3 text-red-600" />
              High: <strong className="font-mono">{meta.legend.high}</strong>
            </span>
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            Numbered badges = detected QA issues
          </span>
        </div>
      </div>
    </div>
  );
}
