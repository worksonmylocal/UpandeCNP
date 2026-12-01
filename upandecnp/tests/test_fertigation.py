"""The fertigation programme: the most specific active one applies, only one is active per section / variety /
farm, the rows are checked, and production's protocol shows it through the production_protocol_feeding hook."""

import frappe
from frappe.tests.utils import FrappeTestCase

from upandecnp.upandecnp.doctype.fertigation_programme.fertigation_programme import programme_for
from upandecnp.upandecnp.fertigation import protocol_feeding

SECTION = "_Test CNP Fert Section"


def _programme(**kw):
	return frappe.get_doc({"doctype": "Fertigation Programme", "section": SECTION, "is_active": 1,
		"rows": [{"cycle": "First cycle", "week_from": 1, "week_to": 4, "ec": 1.5, "ph": 6}], **kw}).insert(ignore_permissions=True)


class TestFertigation(FrappeTestCase):
	def setUp(self):
		frappe.set_user("Administrator")
		if not frappe.db.exists("Production Section", SECTION):
			frappe.get_doc({"doctype": "Production Section", "crop_name": SECTION, "crop_key": "test-cnp-fert", "unit_label": "Bed"}).insert(ignore_permissions=True)
		self.farm = frappe.db.get_value("Farm", {}, "name")
		item = frappe.db.get_value("Item", {"is_stock_item": 1}, "name")
		self.variety = frappe.db.get_value("Production Variety", {"crop": SECTION}) or frappe.get_doc({
			"doctype": "Production Variety", "crop": SECTION, "variety_name": "_Test Fert Variety", "item": item}).insert(ignore_permissions=True).name

	def tearDown(self):
		frappe.db.rollback()

	def test_most_specific_wins(self):
		general = _programme()
		self.assertEqual(programme_for(SECTION, self.variety, self.farm), general.name)
		by_farm = _programme(farm=self.farm)
		self.assertEqual(programme_for(SECTION, self.variety, self.farm), by_farm.name)
		by_variety = _programme(variety=self.variety)
		self.assertEqual(programme_for(SECTION, self.variety, self.farm), by_variety.name)
		exact = _programme(variety=self.variety, farm=self.farm)
		self.assertEqual(programme_for(SECTION, self.variety, self.farm), exact.name)
		self.assertEqual(programme_for(SECTION, None, None), general.name)
		self.assertIsNone(programme_for("No Such Section"))
		self.assertEqual(exact.title, f"{self.variety} · {self.farm}")

	def test_one_active_per_scope_and_rows_checked(self):
		_programme()
		self.assertRaises(frappe.DuplicateEntryError, _programme)
		_programme(is_active=0)  # an old one kept, inactive
		for row in ({"week_from": 5, "week_to": 3}, {"week_from": 1, "ph": 15}, {"week_from": 1, "ec": -1}):
			doc = frappe.get_doc({"doctype": "Fertigation Programme", "section": SECTION, "farm": self.farm, "rows": [row]})
			self.assertRaises(frappe.ValidationError, doc.insert)

	def test_the_protocol_shows_it(self):
		self.assertIsNone(protocol_feeding(SECTION))
		p = _programme(variety=self.variety)
		out = protocol_feeding(SECTION, self.variety, self.farm)
		self.assertEqual(out["rows"][0]["ec"], 1.5)
		self.assertIn(p.name, out["source"]["url"])
		# through production itself, by the installed hook
		if "upande_production" in frappe.get_installed_apps():
			from upande_production.production.logic import protocols as P
			doc = frappe._dict(crop=SECTION, variety=self.variety, farm=None)
			got = P._feeding(doc)
			self.assertEqual(got["feeding_programme"][0]["week_to"], 4)
			self.assertEqual(got["feeding_source"]["label"], self.variety)
