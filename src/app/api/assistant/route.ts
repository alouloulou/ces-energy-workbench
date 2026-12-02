import { NextResponse } from "next/server";
import type { AnalysisResponse, HeatmapMode } from "@/types/building";

interface HistoryTurn {
  role: "user" | "assistant";
  text: string;
}

function buildDeterministicEngineeringReply(
  prompt: string,
  analysis: AnalysisResponse,
  activeView: "baseline" | "variant"
): string {
  const q = prompt.toLowerCase();
  const active = activeView === "variant" ? analysis.variant : analysis.baseline;
  const b = analysis.baseline.summary;
  const v = analysis.variant.summary;
  const d = analysis.deltas;

  const validZones = active.zones.filter((z) => z.calculation_valid);
  const topHeat = [...validZones].sort(
    (a, z) => z.metrics.peak_heating_kw - a.metrics.peak_heating_kw
  );
  const topCool = [...validZones].sort(
    (a, z) => z.metrics.peak_cooling_kw - a.metrics.peak_cooling_kw
  );
  const topEnergy = [...validZones].sort(
    (a, z) => z.metrics.annual_total_kwh_m2 - a.metrics.annual_total_kwh_m2
  );

  if (q.includes("qa") || q.includes("issue") || q.includes("fix") || q.includes("warning")) {
    const errors = active.issues.filter((i) => i.severity === "error");
    const warnings = active.issues.filter((i) => i.severity === "warning");
    if (active.issues.length === 0) {
      return `All ${active.summary.zone_count} zones pass early-stage QA screening checks in the ${activeView} scenario. Zero errors or warnings remain.`;
    }
    const lines = [
      `QA Audit (${activeView.toUpperCase()}): ${errors.length} critical errors, ${warnings.length} warnings across ${active.summary.zone_count} zones.`,
      "",
      "Priority Fixes:",
      ...errors.map(
        (e, idx) => `${idx + 1}. [${e.zone_id} ${e.zone_name}] ${e.message} -> Action: ${e.recommendation}`
      ),
      ...warnings.slice(0, 3).map(
        (w, idx) => `${errors.length + idx + 1}. [${w.zone_id} ${w.zone_name}] ${w.message} -> Action: ${w.recommendation}`
      ),
    ];
    return lines.join("\n");
  }

  if (q.includes("summary") || q.includes("client") || q.includes("report") || q.includes("handover")) {
    return [
      `Executive Engineering Handover (${b.total_area_m2.toLocaleString()} m², ${b.zone_count} Zones — Early-Stage Estimate)`,
      "",
      `• Peak Heating Load: ${b.peak_heating_kw} kW (${b.peak_heating_w_m2} W/m²) -> ${v.peak_heating_kw} kW (${d.peak_heating_pct}%)`,
      `• Peak Cooling Load: ${b.peak_cooling_kw} kW -> ${v.peak_cooling_kw} kW (${d.peak_cooling_pct}%)`,
      `• Annual Heating Demand: ${b.annual_heating_kwh_m2} -> ${v.annual_heating_kwh_m2} kWh/m²a (${d.annual_heating_pct}%)`,
      `• Gross -> Net Final Energy: ${v.annual_gross_final_energy_kwh_m2} -> ${v.annual_final_energy_kwh_m2} kWh/m²a (Est. PV: ${v.pv_self_coverage_pct}%)`,
      `• Est. CO₂ Emissions: ${b.annual_co2_tons} t/a -> ${v.annual_co2_tons} t/a (${d.annual_co2_pct}%, saving ${d.annual_co2_savings_tons} t CO₂/a)`,
      `• Est. Annual Cost Savings: €${d.annual_cost_savings_eur.toLocaleString()}/year`,
    ].join("\n");
  }

  if (topHeat.length === 0) {
    return "No valid zones are currently calculated. Check the QA Validation Log for invalid input errors.";
  }

  return [
    `Deterministic Energy Driver Analysis (${activeView.toUpperCase()} — ${analysis.engine}):`,
    "",
    `• Top Heating Zones: ${topHeat.slice(0, 3).map((z) => `${z.zone_id} ${z.name} (${z.metrics.peak_heating_kw} kW)`).join("; ")}`,
    `• Top Cooling Zones: ${topCool.slice(0, 3).map((z) => `${z.zone_id} ${z.name} (${z.metrics.peak_cooling_kw} kW)`).join("; ")}`,
    `• Highest Specific Gross Energy: ${topEnergy[0].zone_id} ${topEnergy[0].name} at ${topEnergy[0].metrics.annual_total_kwh_m2} kWh/m²a.`,
    "",
    `Variant vs. Baseline Impact: ${analysis.variant.heating_system_label} with active upgrades reduces CO₂ by ${Math.abs(d.annual_co2_pct)}% (${d.annual_co2_savings_tons} t/a) and saves ~€${d.annual_cost_savings_eur.toLocaleString()}/year.`,
  ].join("\n");
}

function buildLiveContext(
  analysis: AnalysisResponse,
  activeView: "baseline" | "variant",
  selectedZoneId?: string,
  heatmapMode?: HeatmapMode,
  isCustomCsv?: boolean
) {
  const summarizeZones = (zones: AnalysisResponse["baseline"]["zones"]) =>
    zones.map((z) => ({
      id: z.zone_id,
      name: z.name,
      use_type: z.use_type,
      orientation: z.orientation,
      valid: z.calculation_valid,
      area_m2: z.floor_area_m2,
      glazing_pct: z.glazing_ratio_pct,
      u_win: z.effective_u_window,
      u_wall: z.effective_u_wall,
      g_summer: z.effective_g_value,
      g_winter: z.effective_g_winter,
      wrg_pct: z.effective_heat_recovery_pct,
      lpd_w_m2: z.effective_lighting_w_m2,
      ach: z.air_change_rate_h,
      occ: z.occupancy_persons,
      heat_kw: z.metrics.peak_heating_kw,
      heat_w_m2: z.metrics.peak_heating_w_m2,
      cool_kw: z.metrics.peak_cooling_kw,
      cool_w_m2: z.metrics.peak_cooling_w_m2,
      ann_heat_kwh_m2: z.metrics.annual_heating_kwh_m2,
      gross_energy_kwh_m2: z.metrics.annual_total_kwh_m2,
      qa_level: z.qa_level,
      issues: z.issues.map((i) => ({
        severity: i.severity,
        code: i.code,
        category: i.category,
        message: i.message,
        recommendation: i.recommendation,
      })),
    }));

  return {
    ui_state: {
      active_view: activeView,
      selected_zone_id: selectedZoneId || null,
      active_heatmap_mode: heatmapMode || "heating",
      dataset_source: isCustomCsv ? "User-Uploaded Custom CSV" : "Illustrative Vienna Office Sample (2,400 m², 12 Zones)",
      csv_column_mapping: analysis.column_mapping,
    },
    engine: analysis.engine,
    disclaimer: analysis.disclaimer,
    climate_and_assumptions: analysis.climate,
    tariffs: analysis.tariffs,
    qa_thresholds: analysis.qa_thresholds,
    baseline: {
      heating_system: analysis.baseline.heating_system_label,
      scenario_params: analysis.baseline.scenario,
      summary: analysis.baseline.summary,
      zones: summarizeZones(analysis.baseline.zones),
    },
    optimized_variant: {
      heating_system: analysis.variant.heating_system_label,
      scenario_params: analysis.variant.scenario,
      summary: analysis.variant.summary,
      zones: summarizeZones(analysis.variant.zones),
    },
    deltas_variant_vs_baseline: analysis.deltas,
  };
}

async function callGemini(
  apiKey: string,
  systemPrompt: string,
  history: HistoryTurn[],
  userPrompt: string
): Promise<{ text: string; model: string } | null> {
  const models = ["gemini-3.8-flash", "gemini-3.5-flash-lite"];

  const contents = [
    ...history.slice(-8).map((turn) => ({
      role: turn.role === "assistant" ? "model" : "user",
      parts: [{ text: turn.text }],
    })),
    {
      role: "user",
      parts: [{ text: userPrompt }],
    },
  ];

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const resp = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents,
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 700,
          },
        }),
      });
      if (!resp.ok) {
        continue;
      }
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || "")
        .join("")
        .trim();
      if (text) {
        return { text, model };
      }
    } catch {
      continue;
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      prompt?: string;
      history?: HistoryTurn[];
      analysis?: AnalysisResponse;
      activeView?: "baseline" | "variant";
      selectedZoneId?: string;
      heatmapMode?: HeatmapMode;
      isCustomCsv?: boolean;
    };

    const prompt = (body.prompt || "Analyze top energy drivers").trim();
    const history = Array.isArray(body.history) ? body.history : [];
    const analysis = body.analysis;
    const activeView = body.activeView === "variant" ? "variant" : "baseline";

    if (!analysis) {
      return NextResponse.json({ error: "Missing calculated analysis payload." }, { status: 400 });
    }

    const geminiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
    if (geminiKey) {
      const liveContext = buildLiveContext(
        analysis,
        activeView,
        body.selectedZoneId,
        body.heatmapMode,
        body.isCustomCsv
      );

      const systemPrompt = [
        "You are the AI Engineering Copilot embedded inside the CES Building-Tech & Energy Automation Workbench.",
        "You have complete, real-time visibility into the current application state, user-uploaded CSV data (if any), room edits, active sliders, Baseline vs. Optimized Variant results, QA issues, tariffs, and physics assumptions in the JSON below.",
        "",
        "STRICT RULES:",
        "1. ONLY cite exact numbers, zone IDs, and QA findings from the live Python JSON below. Never invent calculations or guess numbers.",
        "2. Clearly distinguish Gross Zone Final Energy (pre-PV) from Net Building Final Energy (post-PV), and never claim formal OIB-RL 6 Energieausweis or EN 12831-1 certification (this is an early-stage estimation & QA screening prototype).",
        "3. Be concise, practical, and helpful. Answer both technical building-physics questions and plain-English questions about how the app works, why a room is red/yellow/green, what changed after an edit/CSV upload, or which upgrades give the best ROI.",
        "4. If the user asks about 'this room' or 'the selected room', refer to `ui_state.selected_zone_id`.",
        "5. Output clean plain text only — NEVER use LaTeX syntax ($...$, \\text{}, subscripts/braces) or raw markdown asterisks; write units directly using Unicode (W/m²K, W/m², kWh/m²a, m², CO₂).",
        "",
        "LIVE APPLICATION & PYTHON ENGINE STATE (JSON):",
        JSON.stringify(liveContext),
      ].join("\n");

      const geminiResult = await callGemini(geminiKey, systemPrompt, history, prompt);
      if (geminiResult) {
        return NextResponse.json({
          reply: geminiResult.text,
          mode: geminiResult.model,
        });
      }
    }

    const reply = buildDeterministicEngineeringReply(prompt, analysis, activeView);
    return NextResponse.json({ reply, mode: "deterministic-grounded" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Assistant error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
