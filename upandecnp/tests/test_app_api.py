"""The Crop Nutrition app's programme builder, end to end: a programme is started, its blocks pulled from
production, products loaded and chosen, calculated, signed off and submitted, all through app_api, and the
dashboard answers for the farm. Everything is made here and rolled back."""

import frappe
from frappe.tests.utils import FrappeTestCase

from upandecnp.upandecnp import api as field
from upandecnp.upandecnp import app_api as api

FARM = "_Test CNP App Farm"
SECTION = "_Test CNP App Section"
PHASE = "_Test CNP App Phase"
BLOCK = "_Test CNP App Block"
ITEM = "_Test CNP App CAN"
PRODUCT = "_TCNPCAN"
PROFILE = "_Test CNP App Profile"
SEASON = "2026/2027"


def _ok(r):
	assert "error" not in r, r.get("error")
	return r


def _make(doctype, name, **values):
	if not frappe.db.exists(doctype, name):
		frappe.get_doc({"doctype": doctype, **values}).insert(ignore_permissions=True)
	return name


class TestProgrammeBuilder(FrappeTestCase):
	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		frappe.set_user("Administrator")
		company = frappe.defaults.get_global_default("company") or frappe.db.get_value("Company", {}, "name")
		_make("Farm", FARM, farm_name=FARM, company=company, farm_type=[{"farm_type": frappe.db.get_value("Farm Type", {}, "name")}],
			abbreviation="TCA")
		_make("Production Section", SECTION, crop_name=SECTION, crop_key="test-cnp-app", unit_label="Block")
		utype = [frappe.db.get_value("Production Unit Type", {}, "name")]
		_make("Production Unit", PHASE, unit_name=PHASE, crop=SECTION, unit_type=utype[0], is_group=1, farm=FARM)
		_make("Production Unit", BLOCK, unit_name=BLOCK, crop=SECTION, unit_type=utype[-1], is_group=0, farm=FARM,
			parent_production_unit=PHASE, area_ha=2, plant_count=500,
			cost_center=frappe.db.get_value("Company", company, "cost_center"))
		_make("Item Group", "Fertilizer", item_group_name="Fertilizer", parent_item_group=frappe.db.get_value("Item Group", {"is_group": 1, "parent_item_group": ("in", ("", None))}, "name") or "All Item Groups")
		_make("Item", ITEM, item_code=ITEM, item_name=ITEM, item_group="Fertilizer", is_stock_item=1, valuation_rate=50, stock_uom="Kg" if frappe.db.exists("UOM", "Kg") else "Nos")
		_make("Fertilizer Product", PRODUCT, product_code=PRODUCT, product_name="Test CAN", nutrient="N", item_group="Fertilizer",
			search_terms=ITEM)
		_make("Nutrition Profile", PROFILE, crop_name=PROFILE, section=SECTION,
			yield_tiers=[{"tier_label": "15T", "tier_tonnage": 10, "sort_order": 1}],
			nutrient_rules=[{"fertilizer_product": ITEM, "product": PRODUCT, "nutrient": "N", "rate_per_tonne": 10,
				"bag_weight_kg": 50, "product_nutrient_pct": 26}])
		cls.calendar = frappe.get_doc({"doctype": "Nutrition Calendar", "season": SEASON, "farm": FARM,
			"fertilizer_schedule": [{"nutrient": "N", "application_month": "March", "percentage": 60},
				{"nutrient": "N", "application_month": "September", "percentage": 40}]}).insert(ignore_permissions=True).name
		settings = frappe.get_single("Crop Nutrition Planning Settings")
		settings.set("farms", [r for r in settings.farms if r.farm != FARM])
		cls.warehouse = frappe.db.get_value("Warehouse", {"company": company, "is_group": 0}, "name")
		settings.append("farms", {"farm": FARM, "is_active": 1, "default_profile": PROFILE, "warehouse": cls.warehouse})
		settings.set("programme_approvers", [{"approver": "Administrator", "title": "Agronomist"}])
		settings.require_programme_approval = 0
		settings.save(ignore_permissions=True)
		frappe.flags.pop("cnp_farm_rows", None)

	@classmethod
	def tearDownClass(cls):
		frappe.db.rollback()
		super().tearDownClass()

	def test_build_and_submit(self):
		form = _ok(api.programme_form(FARM))
		self.assertEqual(form["default_profile"], PROFILE)
		self.assertIn(BLOCK, [b["name"] for b in form["blocks"]])

		name = _ok(api.new_programme({"farm": FARM, "season": SEASON, "crop": PROFILE,
			"production_calendar": self.calendar}))["name"]
		p = _ok(api.get_programme(name))
		self.assertEqual(p["actions"]["next"], "pull_blocks")
		self.assertEqual(p["product_options"], [PRODUCT])

		p = _ok(api.programme_step(name, "pull_blocks"))
		self.assertEqual(p["blocks"], 1)
		p = _ok(api.programme_step(name, "load_products"))
		self.assertEqual(p["actions"]["next"], "choose_items")

		choices = _ok(api.product_choices(name, PRODUCT))
		self.assertIn(ITEM, [o["item_code"] for o in choices["options"]])
		p = _ok(api.programme_step(name, "set_item", product=PRODUCT, item=ITEM))
		self.assertEqual(p["actions"]["next"], "calculate")

		p = _ok(api.programme_step(name, "calculate"))
		self.assertEqual(p["lines"], 2)  # one block, one product, two months
		grid = _ok(api.rate_grid(name))
		self.assertEqual(grid["sections"][0]["blocks"][0]["block"], BLOCK)

		# not signed yet: the submit is refused in the envelope, nothing raised
		self.assertIn("error", api.programme_step(name, "submit"))
		p = _ok(api.programme_step(name, "sign", value=1))
		self.assertTrue(p["actions"]["ready_to_send"])
		p = _ok(api.programme_step(name, "submit"))
		self.assertEqual(p["docstatus"], 1)
		self.assertEqual(frappe.db.count("Block Fertilizer Plan", {"fertilizer_programme": name}), 2)

		# a submitted programme cannot be recalculated
		self.assertIn("error", api.programme_step(name, "calculate"))

		dash = _ok(api.get_dashboard(FARM, SEASON))
		self.assertEqual(dash["progress"][0]["total_blocks"], 1)
		self.assertTrue(dash["monthly"])

	def test_field_flow(self):
		"""What the field phone does with a submitted programme, on a site without the old client's Material
		Request / Employee fields: request the fertiliser from the store, see the request, record the work.
		Its own season: block plans are named by block, product, month and season."""
		season = "2027/2028"
		calendar = frappe.get_doc({"doctype": "Nutrition Calendar", "season": season, "farm": FARM,
			"fertilizer_schedule": [{"nutrient": "N", "application_month": "March", "percentage": 100}]}).insert(ignore_permissions=True).name
		name = _ok(api.new_programme({"farm": FARM, "season": season, "crop": PROFILE, "production_calendar": calendar}))["name"]
		for step, kw in (("pull_blocks", {}), ("load_products", {}), ("set_item", {"product": PRODUCT, "item": ITEM}),
				("calculate", {}), ("sign", {"value": 1}), ("submit", {})):
			_ok(api.programme_step(name, step, **kw))
		if not frappe.db.exists("Employee", {"user_id": "Administrator"}):
			frappe.get_doc({"doctype": "Employee", "first_name": "_Test CNP Supervisor", "gender": "Male",
				"date_of_birth": "1990-01-01", "date_of_joining": "2020-01-01", "status": "Active", "user_id": "Administrator",
				"company": frappe.db.get_value("Farm", FARM, "company")}).insert(ignore_permissions=True)
		plan = frappe.get_all("Block Fertilizer Plan", filters={"fertilizer_programme": name}, fields=["name", "total_kg_required"],
			order_by="application_month asc", limit=1)[0]

		req = field.create_store_request(plan.name, plan.total_kg_required)
		self.assertTrue(req["name"])
		self.assertEqual(frappe.db.get_value("Material Request", req["name"], "custom_farm"), FARM)
		again = field.create_store_request(plan.name, plan.total_kg_required)
		self.assertEqual(again["name"], req["name"])  # no second request for the same plan
		self.assertIn(req["name"], [r["name"] for r in field.get_store_requests(farm=FARM)])
		self.assertIn(req["name"], [r["name"] for r in field.get_desk_store_requests(farm=FARM)])
		self.assertGreaterEqual(field.get_home_metrics(farm=FARM)["pending_requests"], 0)

		receipt = frappe.get_doc({"doctype": "Stock Entry", "stock_entry_type": "Material Receipt",
			"company": frappe.db.get_value("Warehouse", self.warehouse, "company"),
			"items": [{"item_code": ITEM, "qty": 1000, "t_warehouse": self.warehouse, "basic_rate": 50,
				"cost_center": frappe.db.get_value("Production Unit", BLOCK, "cost_center")}]})
		receipt.insert(ignore_permissions=True)
		receipt.submit()
		out = field.record_application(plan.name, plan.total_kg_required, application_date=frappe.utils.today())
		self.assertEqual(out["status"], "Applied")
		self.assertIn(frappe.db.get_value("Block Fertilizer Plan", plan.name, "status"), ("Applied", "Verified"))
		self.assertTrue(_ok(api.get_dashboard(FARM, season))["recent"])

	def test_unknown_step_and_delete(self):
		self.assertIn("error", api.programme_step("x", "launch"))
		name = _ok(api.new_programme({"farm": FARM, "season": SEASON, "crop": PROFILE,
			"production_calendar": self.calendar}))["name"]
		self.assertEqual(_ok(api.programme_step(name, "delete"))["deleted"], name)
		self.assertFalse(frappe.db.exists("Fertilizer Programme", name))
