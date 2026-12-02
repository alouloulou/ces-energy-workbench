import unittest
from building_engine import get_sample_vienna_office, parse_csv_schedule, run_analysis


class TestBuildingEngine(unittest.TestCase):
    def test_sample_area_is_2400_and_12_zones(self):
        zones = get_sample_vienna_office()
        self.assertEqual(len(zones), 12)
        total_area = sum(z["floor_area_m2"] for z in zones)
        self.assertAlmostEqual(total_area, 2400.0, places=1)

    def test_baseline_and_variant_physics_and_reconciliation(self):
        res = run_analysis({
            "baseline": {"heating_system": "gas_boiler", "pv_roof_area_m2": 0, "cooling_eer": 3.2},
            "variant": {
                "heating_system": "heat_pump",
                "heat_pump_cop": 4.0,
                "heat_recovery_override": 0.80,
                "window_u_target": 0.80,
                "g_value_target": 0.30,
                "lighting_w_m2_target": 7.5,
                "pv_roof_area_m2": 260,
                "cooling_eer": 3.2,
            },
        })
        b = res["baseline"]["summary"]
        v = res["variant"]["summary"]
        self.assertGreater(b["peak_heating_kw"], v["peak_heating_kw"])
        self.assertGreater(b["peak_cooling_kw"], v["peak_cooling_kw"])
        self.assertGreater(b["annual_co2_tons"], v["annual_co2_tons"])
        self.assertGreater(v["pv_generation_kwh"], 40000)

        # F-06 Reconciliation: Gross Zone Sum == Building Gross, and Gross - PV_self == Net
        var_zone_gross_sum = sum(z["metrics"]["annual_total_final_kwh"] for z in res["variant"]["zones"])
        self.assertAlmostEqual(var_zone_gross_sum, v["annual_gross_final_energy_kwh"], delta=15)
        self.assertAlmostEqual(
            v["annual_gross_final_energy_kwh"] - v["pv_self_consumed_kwh"],
            v["annual_final_energy_kwh"],
            delta=2,
        )

    def test_summer_shading_does_not_penalize_winter_heating(self):
        # F-03 Regression: External summer shading lowers peak cooling without raising winter heating
        res = run_analysis({
            "baseline": {"heating_system": "gas_boiler", "cooling_eer": 3.2},
            "variant": {"heating_system": "gas_boiler", "g_value_target": 0.25, "cooling_eer": 3.2},
        })
        b = res["baseline"]["summary"]
        v = res["variant"]["summary"]
        self.assertLess(v["peak_cooling_kw"], b["peak_cooling_kw"])
        self.assertEqual(v["annual_heating_kwh"], b["annual_heating_kwh"])

    def test_invalid_zero_negative_and_out_of_range_inputs_halted(self):
        # F-01 Regression: Invalid inputs must be flagged and NEVER produce negative loads
        csv_text = (
            "zone_id,name,orientation,floor_area_m2,ceiling_height_m,ext_wall_area_m2,window_area_m2,"
            "u_wall,u_window,g_value,air_change_rate_h,heat_recovery_eff,lighting_w_m2,equipment_w_m2,occupancy_persons\n"
            "E01,Zero Area,S,0,3.2,40,20,0.30,1.20,0.55,1.0,0.5,10,12,5\n"
            "E02,Negative Everything,S,-50,-3,-10,-5,-0.2,-1.0,2.5,-2.0,1.5,-5,-10,-4\n"
        )
        res = run_analysis({"csv_text": csv_text})
        self.assertEqual(res["baseline"]["summary"]["invalid_zone_count"], 2)
        for z in res["baseline"]["zones"]:
            self.assertFalse(z["calculation_valid"])
            self.assertEqual(z["metrics"]["peak_heating_kw"], 0.0)
            self.assertEqual(z["metrics"]["peak_cooling_kw"], 0.0)
            self.assertGreaterEqual(z["metrics"]["peak_cooling_kw"], 0.0)
        e02_codes = {i["code"] for i in res["baseline"]["zones"][1]["issues"]}
        for expected in [
            "INVALID_AREA", "INVALID_DIMENSION", "INVALID_U_VALUE",
            "INVALID_G_VALUE", "INVALID_VENTILATION", "INVALID_HEAT_RECOVERY", "INVALID_INTERNAL_LOAD",
        ]:
            self.assertIn(expected, e02_codes)

    def test_missing_csv_fields_flagged_as_missing_data(self):
        # F-02 Regression: Blank CSV fields must trigger explicit MISSING_DATA warning
        csv_text = (
            "zone_id,name,orientation,floor_area_m2,u_wall,u_window\n"
            "E03,Blank Row,N,,,\n"
        )
        res = run_analysis({"csv_text": csv_text})
        z = res["baseline"]["zones"][0]
        codes = {i["code"] for i in z["issues"]}
        self.assertIn("MISSING_DATA", codes)
        self.assertEqual(z["qa_level"], "medium")

    def test_qa_rules_glazing_shading_lpd_and_oib_distinction(self):
        # F-04, F-05, F-09 Regression
        res = run_analysis({
            "baseline": {"heating_system": "gas_boiler", "cooling_eer": 3.2},
            "variant": {
                "heating_system": "gas_boiler",
                "g_value_target": 0.25,
                "lighting_w_m2_target": 10.0,
                "cooling_eer": 3.2,
            },
        })
        # Z03 in baseline has u_window=1.55 (between 1.40 target and 1.70 OIB non-res limit) -> TARGET_U_WINDOW
        z03_base = next(z for z in res["baseline"]["zones"] if z["zone_id"] == "Z03")
        z03_base_codes = {i["code"] for i in z03_base["issues"]}
        self.assertIn("TARGET_U_WINDOW", z03_base_codes)
        self.assertIn("HIGH_GLAZING_UNSHADED", z03_base_codes)
        self.assertIn("HIGH_LPD", z03_base_codes)

        # Z03 in variant with g_value_target=0.25 -> downgrades to HIGH_GLAZING_RATIO warning (not cleared silently!)
        z03_var = next(z for z in res["variant"]["zones"] if z["zone_id"] == "Z03")
        z03_var_codes = {i["code"]: i["severity"] for i in z03_var["issues"]}
        self.assertEqual(z03_var_codes.get("HIGH_GLAZING_RATIO"), "warning")
        self.assertNotIn("HIGH_GLAZING_UNSHADED", z03_var_codes)
        self.assertNotIn("HIGH_LPD", z03_var_codes)

        # Z09 Server Room cooling recommendation must mention precision cooling; Z03 Meeting must NOT
        z09_base = next(z for z in res["baseline"]["zones"] if z["zone_id"] == "Z09")
        z09_cool = next(i for i in z09_base["issues"] if i["code"] == "CRITICAL_COOLING_DENSITY")
        self.assertIn("precision cooling", z09_cool["recommendation"].lower())

        z03_cool = [i for i in z03_base["issues"] if i["code"] == "CRITICAL_COOLING_DENSITY"]
        if z03_cool:
            self.assertNotIn("cold-aisle", z03_cool[0]["recommendation"].lower())

    def test_german_csv_column_mapping(self):
        csv_text = (
            "Raumnummer;Raumname;Nutzungsart;Ausrichtung;Fläche_NGF;Raumhöhe;Außenwand;Fensterfläche;U_Fenster;WRG;Beleuchtung\n"
            "R01;Büro Süd;Office;S;150;3,2;60;45;1,50;0;14,0\n"
        )
        zones, mapping = parse_csv_schedule(csv_text)
        self.assertEqual(len(zones), 1)
        self.assertEqual(zones[0]["zone_id"], "R01")
        self.assertAlmostEqual(zones[0]["floor_area_m2"], 150.0)
        self.assertAlmostEqual(zones[0]["u_window"], 1.50)
        self.assertIn("floor_area_m2", mapping)


if __name__ == "__main__":
    unittest.main()
