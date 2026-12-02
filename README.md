# CES Building-Tech & Energy Automation Workbench

Early-stage building energy, HVAC load, and OIB-RL 6 QA automation workbench with a **deterministic Python physics engine**, an **interactive 2D building floor plan heatmap**, and a **grounded AI Engineering Copilot**.

## Architecture (Engineering First, AI Second)
- **Python Physics & QA Engine** ([engine/building_engine.py](engine/building_engine.py)):
  - Pure, auditable Austrian OIB-RL 6 / EN 12831 early-stage equations ($H_T$, $H_V$, peak heating/cooling loads, Vienna HDD 3,300 Kd annual balance, CO₂ emissions, PV self-consumption).
  - Automatic German/English BIM & Excel CSV header mapping (`Fläche_NGF`, `Fensterfläche`, `U_Fenster`, `WRG`, etc.).
  - Deterministic QA validator flagging OIB-RL 6 U-value exceedances, summer overheating glazing ratios, missing heat recovery, and high lighting/cooling densities.
- **Interactive 2D Building Floor Plan & Heatmap** ([src/components/FloorPlanHeatmap.tsx](src/components/FloorPlanHeatmap.tsx)):
  - Connected directly to the live Python calculation results (not static mock data).
  - 4 live heatmap modes: **Heating Demand**, **Cooling Demand**, **Energy Consumption**, and **QA Validation Issues** (Green / Yellow / Red).
  - Click any zone to inspect thermal splits, QA findings, and override room parameters with instant Python recalculation.
- **AI Engineering Copilot** ([src/components/AiAssistantDrawer.tsx](src/components/AiAssistantDrawer.tsx)):
  - Collapsible utility drawer grounded strictly in the already-computed Python JSON results (supports optional `ANTHROPIC_API_KEY` with a deterministic grounded fallback).

## Run Locally
```bash
# Run Python physics engine unit tests
python -m unittest discover -s engine -v

# Start the web workbench (calls Python engine live via /api/calculate)
npm install
npm run dev
```
Open `http://localhost:3000`.
