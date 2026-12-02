"""The contract with production (docs/production-contract.md), both ways: crop nutrition's records show on
production's block through the production_unit_activity hook, and production's figures (variety, area, plants,
stage, labour) show on crop nutrition's pages. Everything is made here and rolled back."""

from unittest import mock

import frappe
from frappe.tests.utils import FrappeTestCase
from frappe.utils import today

from upandecnp.upandecnp import app_api as api
from upandecnp.upandecnp import contract, production

FARM = "_Test CNP Contract Farm"
SECTION = "_Test CNP Contract Section"
PHASE = "_Test CNP Contract Phase"
BLOCK = "_Test CNP Contract Block"
SEASON = "2026/2027"


def _make(doctype, name, **values):
	if not frappe.db.exists(doctype, name):
		frappe.get_doc({"doctype": doctype, **values}).insert(ignore_permissions=True)
	return name


def _ok(r):
	assert "error" not in r, r.get("error")
	return r


class TestProductionContract(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		company = frappe.defaults.get_global_default("company") or frappe.db.get_value("Company", {}, "name")
		_make("Farm", FARM, farm_name=FARM, company=company, farm_type=[{"farm_type": frappe.db.get_value("Farm Type", {}, "name")}],
			abbreviation="TCC")
		_make("Production Section", SECTION, crop_name=SECTION, crop_key="test-cnp-contract", unit_label="Block")
		utype = [frappe.db.get_value("Production Unit Type", {}, "name")]
		_make("Production Unit", PHASE, unit_name=PHASE, crop=SECTION, unit_type=utype[0], is_group=1, farm=FARM)
		_make("Production Unit", BLOCK, unit_name=BLOCK, crop=SECTION, unit_type=utype[-1], is_group=0, farm=FARM,
			parent_production_unit=PHASE, area_ha=3, plant_count=600)
		cls.leaf = frappe.get_doc({"doctype": "Leaf Analysis", "block": BLOCK, "sampling_date": today(), "season": SEASON,
			"laboratory": "Test Lab", "farm": FARM}).insert(ignore_permissions=True).name

	@classmethod
	def tearDownClass(cls):
		frappe.db.rollback()
		super().tearDownClass()

	# -- crop nutrition -> production ------------------------------------------------------------------------

	def test_hook_is_declared(self):
		self.assertIn("upandecnp.upandecnp.contract.unit_activity", frappe.get_hooks("production_unit_activity"))

	def test_block_activity_links_into_the_app(self):
		rows = contract.unit_activity(BLOCK)
		leaf = [r for r in rows if r["title"] == "Leaf analysis sampled"]
		self.assertEqual(len(leaf), 1)
		self.assertEqual(leaf[0]["source"], "Crop Nutrition")
		self.assertTrue(leaf[0]["url"].startswith("/nutrition_app#/leaf?open=Leaf%20Analysis/"))

	def test_section_activity_covers_its_blocks(self):
		self.assertTrue(any(BLOCK in (r["detail"] or "") or r["title"] == "Leaf analysis sampled" for r in contract.unit_activity(PHASE)))

	def test_nothing_for_an_unknown_unit(self):
		self.assertEqual(contract.unit_activity(None), [])
		self.assertEqual(contract.unit_activity("_No Such Unit"), [])

	def test_production_shows_it_on_the_block(self):
		from upande_production.api.production import get_unit
		out = get_unit(BLOCK)
		self.assertIn("Leaf analysis sampled", [r["title"] for r in out["plugin_activity"]])

	# -- production -> crop nutrition ------------------------------------------------------------------------

	def test_context_from_production(self):
		c = production.context([BLOCK])[BLOCK]
		self.assertEqual(c["section"], PHASE)
		self.assertEqual(c["section_name"], PHASE)
		self.assertEqual(c["area_ha"], 3)
		self.assertEqual(c["plant_count"], 600)
		self.assertEqual(c["labour"]["entries"], 0)

	def test_context_without_production_contract(self):
		with mock.patch.dict("sys.modules", {"upande_production.production.logic.plugins": None}):
			self.assertEqual(production.context([BLOCK]), {})

	def test_record_rows_carry_production_columns(self):
		rows = _ok(api.list_records("Leaf Analysis", FARM))["rows"]
		row = next(r for r in rows if r["name"] == self.leaf)
		self.assertEqual(row["ctx_section"], PHASE)
		self.assertEqual(row["ctx_area_ha"], 3)
		self.assertEqual(row["ctx_plants"], 600)

	def test_blocks_page_has_production_and_nutrition(self):
		rows = _ok(api.list_blocks(FARM))["rows"]
		b = next((r for r in rows if r["name"] == BLOCK), None)
		if b is None:  # the site limits Blocks to sections using crop nutrition, and this test section is not one
			self.assertFalse(api._nutrition_sections() is None)
			return
		self.assertEqual(b["section_name"], PHASE)
		self.assertEqual(str(b["last_leaf_analysis"]), today())

	def test_dashboard_has_every_panel(self):
		d = _ok(api.get_dashboard(FARM))
		for key in ("weekly", "store", "corrections", "budgets", "programmes", "leaf_recent", "fertigation", "production"):
			self.assertIn(key, d)
		self.assertEqual(len(d["weekly"]), 12)
		self.assertIn(self.leaf, [r["name"] for r in d["leaf_recent"]])
