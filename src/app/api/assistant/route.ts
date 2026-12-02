import { NextResponse } from "next/server";
import type { AnalysisResponse } from "@/types/building";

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

  const topHeat = [...active.zones].sort(
    (a, z) => z.metrics.peak_heating_kw - a.metrics.peak_heating_kw
  );
  const topCool = [...active.zones].sort(
    (a, z) => z.metrics.peak_cooling_kw - a.metrics.peak_cooling_kw
  );
  const topEnergy = [...active.zones].sort(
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
      `Executive Engineering Handover — Vienna Office (${b.total_area_m2.toLocaleString()} m², ${b.zone_count} Zones)`,
      "",
      `• Peak Heating Load: ${b.peak_heating_kw} kW (${b.peak_heating_w_m2} W/m²) -> ${v.peak_heating_kw} kW (${d.peak_heating_pct}%)`,
      `• Peak Cooling Load: ${b.peak_cooling_kw} kW -> ${v.peak_cooling_kw} kW (${d.peak_cooling_pct}%)`,
      `• Annual Heating Demand: ${b.annual_heating_kwh_m2} -> ${v.annual_heating_kwh_m2} kWh/m²a (${d.annual_heating_pct}%)`,
      `• CO₂ Emissions: ${b.annual_co2_tons} t/a -> ${v.annual_co2_tons} t/a (${d.annual_co2_pct}%, saving ${d.annual_co2_savings_tons} t CO₂/a)`,
      `• Estimated Energy Cost Savings: €${d.annual_cost_savings_eur.toLocaleString()}/year (PV coverage: ${v.pv_self_coverage_pct}%)`,
      "",
      `Primary Engineering Focus: ${topHeat[0].zone_id} ${topHeat[0].name} dominates heating (${topHeat[0].metrics.peak_heating_kw} kW), while ${topCool[0].zone_id} ${topCool[0].name} leads peak cooling (${topCool[0].metrics.peak_cooling_kw} kW).`,
    ].join("\n");
  }

  if (q.includes("cool") || q.includes("summer") || q.includes("overheat")) {
    return [
      `Top Peak Cooling Drivers (${activeView.toUpperCase()} — Total ${active.summary.peak_cooling_kw} kW):`,
      ...topCool.slice(0, 3).map(
        (z, i) =>
          `${i + 1}. ${z.zone_id} ${z.name}: ${z.metrics.peak_cooling_kw} kW (${z.metrics.peak_cooling_w_m2} W/m²) — Solar: ${z.metrics.cooling_solar_kw} kW, Internal: ${z.metrics.cooling_internal_kw} kW.`
      ),
      "",
      "Recommended Measures: Prioritize external automated shading (g ≤ 0.30–0.35) on South/SW/SE facades and isolate Server Core (Z09) precision cooling from comfort HVAC.",
    ].join("\n");
  }

  return [
    `Deterministic Energy Driver Analysis (${activeView.toUpperCase()} — Python OIB-RL 6 Engine):`,
    "",
    `• Top Heating Zones: ${topHeat.slice(0, 3).map((z) => `${z.zone_id} ${z.name} (${z.metrics.peak_heating_kw} kW, ${z.metrics.peak_heating_vent_pct}% vent)`).join("; ")}`,
    `• Top Cooling Zones: ${topCool.slice(0, 3).map((z) => `${z.zone_id} ${z.name} (${z.metrics.peak_cooling_kw} kW)`).join("; ")}`,
    `• Highest Specific Energy: ${topEnergy[0].zone_id} ${topEnergy[0].name} at ${topEnergy[0].metrics.annual_total_kwh_m2} kWh/m²a.`,
    "",
    `Variant vs. Baseline Impact: Switching to ${analysis.variant.heating_system_label} with current envelope/PV settings cuts CO₂ by ${Math.abs(d.annual_co2_pct)}% (${d.annual_co2_savings_tons} t/a) and saves ~€${d.annual_cost_savings_eur.toLocaleString()}/year.`,
  ].join("\n");
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      prompt?: string;
      analysis?: AnalysisResponse;
      activeView?: "baseline" | "variant";
    };

    const prompt = (body.prompt || "Analyze top energy drivers").trim();
    const analysis = body.analysis;
    const activeView = body.activeView === "variant" ? "variant" : "baseline";

    if (!analysis) {
      return NextResponse.json({ error: "Missing calculated analysis payload." }, { status: 400 });
    }

    // Optional live LLM enhancement if ANTHROPIC_API_KEY is configured; otherwise deterministic grounded engine
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (anthropicKey) {
      try {
        const compactContext = {
          activeView,
          baseline_summary: analysis.baseline.summary,
          variant_summary: analysis.variant.summary,
          deltas: analysis.deltas,
          zones: (activeView === "variant" ? analysis.variant : analysis.baseline).zones.map((z) => ({
            id: z.zone_id,
            name: z.name,
            area_m2: z.floor_area_m2,
            peak_heat_kw: z.metrics.peak_heating_kw,
            peak_cool_kw: z.metrics.peak_cooling_kw,
            annual_kwh_m2: z.metrics.annual_total_kwh_m2,
            issues: z.issues.map((i) => `${i.severity}: ${i.message}`),
          })),
        };
        const resp = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": anthropicKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: "claude-3-5-haiku-latest",
            max_tokens: 450,
            system:
              "You are a concise Austrian building technology engineering assistant at CES clean energy solutions. ONLY cite exact numbers from the provided Python calculation JSON. Never invent calculations.",
            messages: [
              {
                role: "user",
                content: `Python Calculation JSON:\n${JSON.stringify(compactContext)}\n\nEngineer Question: ${prompt}`,
              },
            ],
          }),
        });
        if (resp.ok) {
          const data = await resp.json();
          const text = data?.content?.[0]?.text;
          if (text) {
            return NextResponse.json({ reply: text, mode: "claude-api" });
          }
        }
      } catch {
        // Fall through cleanly to deterministic grounded analysis
      }
    }

    const reply = buildDeterministicEngineeringReply(prompt, analysis, activeView);
    return NextResponse.json({ reply, mode: "deterministic-grounded" });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Assistant error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
