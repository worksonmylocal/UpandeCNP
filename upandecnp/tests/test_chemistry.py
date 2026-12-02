"""The chemistry of the tank: dissociation into ions, the compatibility rules a mix triggers, the A/B split, and the
PubChem lookup (mocked: no test talks to PubChem)."""

from unittest.mock import patch

import frappe
from frappe.tests.utils import FrappeTestCase

from upandecnp.upandecnp import chemistry

P = "_Test Chem "


def _compound(name, kind="Ion", charge=0, mm=0, ions=None, display=None):
	if frappe.db.exists("Chemical Compound", P + name):
		frappe.delete_doc("Chemical Compound", P + name, force=True)
	return frappe.get_doc({"doctype": "Chemical Compound", "compound_name": P + name, "kind": kind, "charge": charge,
		"molar_mass": mm, "display_formula": display or name,
		"ions": [{"ion": P + i, "moles_per_mole": n} for i, n in (ions or [])]}).insert(ignore_permissions=True)


def _product(code, compounds):
	return frappe.get_doc({"doctype": "Fertilizer Product", "product_code": P + code, "product_name": P + code,
		"search_terms": code, "compounds": [{"compound": P + c, "percent": pct} for c, pct in compounds]}).insert(ignore_permissions=True)


def _tank(tank, lines, volume=1000, ph=None):
	return {"tank": tank, "volume_l": volume, "ph": ph, "lines": [{"product": P + p, **q} for p, q in lines]}


class TestChemistry(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		_compound("Ca", charge=2, mm=40.078, display="Ca2+")
		_compound("NO3", charge=-1, mm=62.004)
		_compound("K", charge=1, mm=39.098)
		_compound("SO4", charge=-2, mm=96.06)
		_compound("Fe chelate", kind="Chelate", mm=367.05)
		frappe.get_doc("Chemical Compound", P + "Fe chelate").append("ions", {"ion": P + "Fe chelate", "moles_per_mole": 1}).save()
		_compound("CaNO3", kind="Salt", mm=164.09, ions=[("Ca", 1), ("NO3", 2)])
		_compound("K2SO4", kind="Salt", mm=174.26, ions=[("K", 2), ("SO4", 1)])
		_compound("KNO3", kind="Salt", mm=101.10, ions=[("K", 1), ("NO3", 1)])
		_product("CN", [("CaNO3", 100)])
		_product("SOP", [("K2SO4", 100)])
		_product("KN", [("KNO3", 100)])
		_product("FE", [("Fe chelate", 100)])
		_product("BARE", [])
		frappe.get_doc({"doctype": "Compound Compatibility Rule", "rule_name": P + "Ca with SO4", "ion_a": P + "Ca", "ion_b": P + "SO4",
			"severity": "Severe", "effect": "precipitates as calcium sulphate", "advice": "separate tanks", "enabled": 1}).insert(ignore_permissions=True)
		frappe.get_doc({"doctype": "Compound Compatibility Rule", "rule_name": P + "Fe above 6.5", "ion_a": P + "Fe chelate",
			"severity": "Caution", "ph_above": 6.5, "effect": "iron drops out", "enabled": 1}).insert(ignore_permissions=True)

	def tearDown(self):
		frappe.db.rollback()

	# -- dissociation ----------------------------------------------------------------------------------

	def test_dissociation_concentrations(self):
		# 164.09 kg of calcium nitrate in 1000 L is 1 mol/L of salt: 1000 mmol/L Ca2+ and 2000 mmol/L NO3-
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 164.09})])], dilution=100)
		self.assertNotIn("error", r)
		ions = {i["ion"]: i for i in r["tanks"][0]["ions"]}
		self.assertAlmostEqual(ions[P + "Ca"]["mmol_l"], 1000, places=2)
		self.assertAlmostEqual(ions[P + "NO3"]["mmol_l"], 2000, places=2)
		self.assertAlmostEqual(ions[P + "Ca"]["meq_l"], 2000, places=2)
		self.assertAlmostEqual(ions[P + "Ca"]["g_l"], 40.078, places=2)
		# cations first; the EC estimate is cation meq/L over 10, and the field gets 1/100 of it
		self.assertEqual(r["tanks"][0]["ions"][0]["ion"], P + "Ca")
		self.assertAlmostEqual(r["tanks"][0]["ec_ms"], 200, places=1)
		field = {i["ion"]: i for i in r["field"]["ions"]}
		self.assertAlmostEqual(field[P + "Ca"]["mmol_l"], 10, places=2)
		self.assertAlmostEqual(r["field"]["ec_ms"], 2, places=2)

	def test_percent_of_tank_and_unmapped(self):
		# 10 % w/v of a 500 L tank is 50 kg
		r = chemistry.analyse_mix([_tank("A", [("KN", {"pct": 10}), ("BARE", {"kg": 5})], volume=500)])
		t = r["tanks"][0]
		kn = next(p for p in t["products"] if p["product"] == P + "KN")
		self.assertAlmostEqual(kn["kg"], 50)
		ions = {i["ion"]: i for i in t["ions"]}
		self.assertAlmostEqual(ions[P + "K"]["mmol_l"], 50 * 1000 / 101.10 * 1000 / 500, places=2)
		self.assertEqual(r["unmapped"], [P + "BARE"])
		self.assertFalse(next(p for p in t["products"] if p["product"] == P + "BARE")["mapped"])

	def test_editing_the_ion_rows_changes_the_answer(self):
		doc = frappe.get_doc("Chemical Compound", P + "K2SO4")
		doc.ions[0].moles_per_mole = 1  # an (incorrect) edit is data, and the mix follows it
		doc.save()
		r = chemistry.analyse_mix([_tank("B", [("SOP", {"kg": 174.26})])])
		ions = {i["ion"]: i for i in r["tanks"][0]["ions"]}
		self.assertAlmostEqual(ions[P + "K"]["mmol_l"], 1000, places=2)

	# -- compatibility --------------------------------------------------------------------------------

	def test_clash_in_one_tank_and_split(self):
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25}), ("SOP", {"kg": 10}), ("KN", {"kg": 10})]), _tank("B", [])])
		hits = [h for h in r["tanks"][0]["rules"] if h["rule"] == P + "Ca with SO4"]
		self.assertEqual(len(hits), 1)
		h = hits[0]
		self.assertEqual(h["severity"], "Severe")
		self.assertEqual(h["symbol_a"], "Ca2+")
		self.assertEqual(h["products_a"], [P + "CN"])
		self.assertEqual(h["products_b"], [P + "SOP"])
		self.assertFalse(h["conditional"])
		split = r["split"]
		self.assertEqual(split["clashes_now"], 1)
		self.assertEqual(split["clashes_after"], 0)
		self.assertNotEqual(P + "CN" in split["A"], P + "SOP" in split["A"])
		self.assertEqual(len(split["moves"]), 1)  # one product moves; the rest stay where they were

	def test_no_clash_across_tanks(self):
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25})]), _tank("B", [("SOP", {"kg": 10})])])
		self.assertFalse([h for t in r["tanks"] for h in t["rules"] if h["rule"].startswith(P)])
		self.assertEqual(r["split"]["moves"], [])

	def test_line_check_diluted_fine(self):
		# 25 kg CN in A (152.4 mmol/L Ca), 10 kg SOP in B (57.4 mmol/L SO4), at 1:100: 1.52 x 0.57 = 0.87, under 50
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25})]), _tank("B", [("SOP", {"kg": 10})])], dilution=100)
		hit = next(h for h in r["field"]["rules"] if h["rule"] == P + "Ca with SO4")
		self.assertAlmostEqual(hit["mmol_a"], 25000 / 164.09 / 100, places=3)
		self.assertAlmostEqual(hit["mmol_b"], 10000 / 174.26 / 100, places=3)
		self.assertAlmostEqual(hit["ion_product"], hit["mmol_a"] * hit["mmol_b"], places=2)
		self.assertEqual(hit["limit"], chemistry.LINE_LIMIT["Severe"])
		self.assertFalse(hit["clashes"])

	def test_line_check_still_clashes_concentrated(self):
		# 400 kg CN and 150 kg SOP at 1:10: 243.8 x 86.1 mmol2/L2, far over the default 50
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 400})]), _tank("B", [("SOP", {"kg": 150})])], dilution=10)
		hit = next(h for h in r["field"]["rules"] if h["rule"] == P + "Ca with SO4")
		self.assertTrue(hit["clashes"])
		self.assertEqual(r["field"]["rules"][0]["rule"], P + "Ca with SO4")  # clashing first

	def test_line_check_rule_limit_and_absent_ions(self):
		frappe.db.set_value("Compound Compatibility Rule", P + "Ca with SO4", "ion_product_limit", 0.5)
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25})]), _tank("B", [("SOP", {"kg": 10})])], dilution=100)
		hit = next(h for h in r["field"]["rules"] if h["rule"] == P + "Ca with SO4")
		self.assertEqual(hit["limit"], 0.5)
		self.assertTrue(hit["clashes"])
		# only one side present in the line: not listed; one-ion rules never are
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25}), ("FE", {"kg": 1})])])
		self.assertFalse([h for h in r["field"]["rules"] if h["rule"].startswith(P)])

	def test_ph_rule(self):
		mix = lambda ph: chemistry.analyse_mix([_tank("A", [("FE", {"kg": 1})], ph=ph)])["tanks"][0]["rules"]
		rule = P + "Fe above 6.5"
		no_ph = [h for h in mix(None) if h["rule"] == rule]
		self.assertTrue(no_ph and no_ph[0]["conditional"])
		self.assertIn("6.5", no_ph[0]["ph_note"])
		self.assertFalse([h for h in mix(5.8) if h["rule"] == rule])
		high = [h for h in mix(7.2) if h["rule"] == rule]
		self.assertTrue(high and not high[0]["conditional"])
		self.assertIn(rule, chemistry.analyse_mix([_tank("A", [("FE", {"kg": 1})], ph=7.2)])["split"]["remaining"])
		# only conditional (no pH given): nothing for a split to fix
		self.assertNotIn(rule, chemistry.analyse_mix([_tank("A", [("FE", {"kg": 1})])])["split"]["remaining"])

	def test_disabled_rule_is_ignored(self):
		frappe.db.set_value("Compound Compatibility Rule", P + "Ca with SO4", "enabled", 0)
		r = chemistry.analyse_mix([_tank("A", [("CN", {"kg": 25}), ("SOP", {"kg": 10})])])
		self.assertFalse([h for h in r["tanks"][0]["rules"] if h["rule"] == P + "Ca with SO4"])

	def test_rule_validation(self):
		bad = frappe.get_doc({"doctype": "Compound Compatibility Rule", "rule_name": P + "bad", "ion_a": P + "Ca", "effect": "x"})
		self.assertRaises(frappe.ValidationError, bad.insert)
		over = frappe.get_doc({"doctype": "Fertilizer Product", "product_code": P + "OVER", "search_terms": "x",
			"compounds": [{"compound": P + "KNO3", "percent": 80}, {"compound": P + "K2SO4", "percent": 40}]})
		self.assertRaises(frappe.ValidationError, over.insert)

	# -- PubChem lookup (mocked) ---------------------------------------------------------------------

	def _fake(self, has_3d=True):
		calls = []
		sdf = "\n  fake\n\n  1  0  0     0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\nM  END\n$$$$\n"

		def get(path, as_json=True):
			calls.append(path)
			if "/property/" in path:
				return {"PropertyTable": {"Properties": [{"CID": 99999901, "MolecularFormula": "CH4N2O", "MolecularWeight": "60.06",
					"SMILES": "C(=O)(N)N", "IUPACName": "test urea"}]}}
			if "record_type=3d" in path:
				return sdf.replace("fake", "fake3d") if has_3d else None
			if "record_type=2d" in path:
				return sdf.replace("fake", "fake2d")
			return None
		return get, calls

	def test_lookup_creates_and_caches(self):
		get, calls = self._fake(has_3d=True)
		with patch.object(chemistry, "_get", side_effect=get), patch.object(chemistry, "lookup_enabled", return_value=True):
			r = chemistry.lookup_compound(P + "lookup urea")
			self.assertNotIn("error", r)
			doc = frappe.get_doc("Chemical Compound", r["name"])
			self.assertEqual(doc.pubchem_cid, 99999901)
			self.assertEqual(doc.formula, "CH4N2O")
			self.assertAlmostEqual(doc.molar_mass, 60.06)
			self.assertEqual(doc.structure_dim, "3D")
			self.assertIn("fake3d", doc.structure_sdf)
			# only the name went out, URL-quoted
			self.assertIn("name/_Test%20Chem%20lookup%20urea/property", calls[0])
			n = len(calls)
			# cached: a second lookup does not call PubChem; refresh does
			chemistry.lookup_compound(P + "lookup urea")
			self.assertEqual(len(calls), n)
			chemistry.lookup_compound("99999901", refresh=1)
			self.assertGreater(len(calls), n)
			self.assertIn("cid/99999901/property", calls[n])

	def test_lookup_falls_back_to_2d(self):
		get, calls = self._fake(has_3d=False)
		with patch.object(chemistry, "_get", side_effect=get), patch.object(chemistry, "lookup_enabled", return_value=True):
			r = chemistry.lookup_compound(P + "flat salt")
			doc = frappe.get_doc("Chemical Compound", r["name"])
			self.assertEqual(doc.structure_dim, "2D")
			self.assertIn("fake2d", doc.structure_sdf)
			self.assertTrue(any("record_type=3d" in c for c in calls))

	def test_lookup_not_found_and_switched_off(self):
		with patch.object(chemistry, "_get", return_value=None), patch.object(chemistry, "lookup_enabled", return_value=True):
			r = chemistry.lookup_compound(P + "no such thing")
			self.assertIn("error", r)
			self.assertFalse(frappe.db.exists("Chemical Compound", P + "no such thing"))
		with patch.object(chemistry, "_get") as get, patch.object(chemistry, "lookup_enabled", return_value=False):
			r = chemistry.lookup_compound(P + "lookup urea")
			self.assertIn("switched off", r["error"])
			get.assert_not_called()

	def test_lookup_unreachable(self):
		with patch.object(chemistry, "_get", side_effect=ConnectionError("down")), patch.object(chemistry, "lookup_enabled", return_value=True):
			r = chemistry.lookup_compound(P + "offline")
			self.assertIn("could not be reached", r["error"])

	def test_setting_defaults_on(self):
		self.assertEqual(frappe.get_meta("Crop Nutrition Planning Settings").get_field("lookup_pubchem").default, "1")
