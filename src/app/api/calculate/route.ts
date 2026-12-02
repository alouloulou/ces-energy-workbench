import { NextResponse } from "next/server";
import { spawn } from "node:child_process";
import path from "node:path";

function runPythonEngine(payload: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const scriptPath = path.join(process.cwd(), "engine", "building_engine.py");
    const pythonCmd = process.platform === "win32" ? "python" : "python3";

    const child = spawn(pythonCmd, [scriptPath], {
      cwd: process.cwd(),
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf-8");
    });

    child.on("error", (err) => {
      reject(new Error(`Failed to start Python engine: ${err.message}`));
    });

    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`Python engine exited with code ${code}: ${stderr}`));
      } else {
        resolve(stdout);
      }
    });

    child.stdin.write(JSON.stringify(payload ?? {}));
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawOutput = await runPythonEngine(body);
    const parsed = JSON.parse(rawOutput);
    return NextResponse.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown calculation error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET() {
  try {
    const rawOutput = await runPythonEngine({
      baseline: {
        heating_system: "gas_boiler",
        heat_pump_cop: 3.8,
        pv_roof_area_m2: 0,
        cooling_eer: 3.2,
      },
      variant: {
        heating_system: "heat_pump",
        heat_pump_cop: 4.0,
        heat_recovery_override: 0.78,
        window_u_target: 0.85,
        g_value_target: 0.35,
        lighting_w_m2_target: 7.5,
        pv_roof_area_m2: 260,
        cooling_eer: 3.2,
      },
    });
    const parsed = JSON.parse(rawOutput);
    return NextResponse.json(parsed);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown calculation error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
