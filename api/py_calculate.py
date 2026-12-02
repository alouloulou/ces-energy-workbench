from http.server import BaseHTTPRequestHandler
import json
import os
import sys

# Ensure project root and engine/ are importable on Vercel Python runtime
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ENGINE_DIR = os.path.join(ROOT_DIR, "engine")
if ENGINE_DIR not in sys.path:
    sys.path.insert(0, ENGINE_DIR)

from building_engine import run_analysis


DEFAULT_GET_PAYLOAD = {
    "baseline": {
        "heating_system": "gas_boiler",
        "heat_pump_cop": 3.8,
        "pv_roof_area_m2": 0,
        "cooling_eer": 3.2,
    },
    "variant": {
        "heating_system": "heat_pump",
        "heat_pump_cop": 4.0,
        "heat_recovery_override": 0.78,
        "window_u_target": 0.85,
        "g_value_target": 0.30,
        "lighting_w_m2_target": 7.5,
        "pv_roof_area_m2": 260,
        "cooling_eer": 3.2,
    },
}


class handler(BaseHTTPRequestHandler):
    def _send_json(self, status_code: int, data: dict) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        try:
            result = run_analysis(DEFAULT_GET_PAYLOAD)
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def do_POST(self) -> None:
        try:
            content_length = int(self.headers.get("Content-Length", "0"))
            raw_body = self.rfile.read(content_length).decode("utf-8") if content_length > 0 else "{}"
            payload = json.loads(raw_body) if raw_body.strip() else {}
            result = run_analysis(payload)
            self._send_json(200, result)
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})
