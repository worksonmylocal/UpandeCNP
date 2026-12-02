"""When a round falls (utils/season.py) and the dashboard figures built on it (api.py).

A season reads "2026/2027" and straddles the year end; a plan names only its month. TestRoundYear is pure.
TestDueAndOverdue feeds get_upcoming_and_overdue and the progress check fixed plans and a fixed today, so it
reads nothing from the site. TestStockPanel reads the site's own submitted programmes and is skipped without one.
"""

import unittest
from unittest import mock

import frappe
from frappe.utils import getdate

from upandecnp.upandecnp import api
from upandecnp.upandecnp.utils import season

MARCH = 3
TODAY = getdate("2026-12-02")


def _plan(month, year=None, season_name="2026/2027", status="Planned", block="B1", name=None):
	return frappe._dict(name=name or f"{block}-{month}", block=block, fertilizer_product="ITEM-1",
		fertilizer_product_name="Calcium ammonium nitrate", application_month=month, application_year=year,
		season=season_name, total_kg_required=10, status=status)


class TestRoundYear(unittest.TestCase):
	def test_month_before_the_season_start_is_next_year(self):
		self.assertEqual(season.round_year("January", 2026, "2026/2027", MARCH), 2027)
		self.assertEqual(season.round_year("February", None, "2026/2027", MARCH), 2027)

	def test_month_from_the_season_start_is_the_first_year(self):
		self.assertEqual(season.round_year("March", 2026, "2026/2027", MARCH), 2026)
		self.assertEqual(season.round_year("December", None, "2026/2027", MARCH), 2026)

	def test_a_season_starting_in_january_keeps_every_month_in_its_year(self):
		self.assertEqual(season.round_year("January", None, "2026/2027", 1), 2026)
		self.assertEqual(season.round_year("December", None, "2026/2027", 1), 2026)

	def test_an_explicit_later_year_is_kept(self):
		# a round pushed past December carries its own year: not moved on again
		self.assertEqual(season.round_year("January", 2027, "2026/2027", MARCH), 2027)
		self.assertEqual(season.round_year("March", 2027, "2026/2027", MARCH), 2027)

	def test_month_passed_reads_the_round_year(self):
		self.assertFalse(season.month_passed("January", TODAY, 2026, "2026/2027", MARCH))
		self.assertTrue(season.month_passed("November", TODAY, 2026, "2026/2027", MARCH))
		self.assertFalse(season.month_passed("December", TODAY, 2026, "2026/2027", MARCH))
		self.assertTrue(season.month_passed("January", TODAY, 2026, "2026/2027", 1))

	def test_round_start_and_end(self):
		self.assertEqual(season.round_start("February", None, "2026/2027", MARCH), getdate("2027-02-01"))
		self.assertEqual(season.round_end("February", None, "2026/2027", MARCH), getdate("2027-02-28"))
		self.assertIsNone(season.round_start("Someday", None, "2026/2027", MARCH))


class TestDueAndOverdue(unittest.TestCase):
	def setUp(self):
		patches = [
			mock.patch("frappe.utils.today", return_value=str(TODAY)),
			mock.patch.object(season, "season_start_month", return_value=MARCH),
		]
		for p in patches:
			p.start()
			self.addCleanup(p.stop)

	def _due(self, plans):
		real = frappe.get_all

		def get_all(doctype, *args, **kwargs):
			return [frappe._dict(p) for p in plans] if doctype == "Block Fertilizer Plan" else real(doctype, *args, **kwargs)

		with mock.patch.object(api, "resolve_farm_scope", return_value=None), \
				mock.patch.object(frappe, "get_all", side_effect=get_all), \
				mock.patch.object(api, "_attach_product_names", side_effect=lambda rows, *a, **k: rows):
			return api.get_upcoming_and_overdue()

	def test_january_of_the_season_is_coming_not_overdue(self):
		out = self._due([_plan("January", 2026, block=f"B{i}") for i in range(3)])
		self.assertEqual(out["overdue_count"], 0)
		self.assertEqual(out["upcoming_count"], 3)
		self.assertEqual({r["application_year"] for r in out["upcoming"]}, {2027})
		self.assertEqual(out["upcoming"][0]["days"], 30)

	def test_this_month_is_due_and_last_month_overdue(self):
		out = self._due([_plan("December", 2026, block="B1"), _plan("November", 2026, block="B2"),
			_plan("April", 2026, block="B3"), _plan("June", 2026, block="B4")])
		self.assertEqual([(r["block"], r["days"]) for r in out["upcoming"]], [("B1", 0)])
		# longest overdue first
		self.assertEqual([r["block"] for r in out["overdue"]], ["B3", "B4", "B2"])
		self.assertEqual(out["overdue_count"], 3)

	def test_far_months_are_neither(self):
		out = self._due([_plan("February", 2026), _plan("March", 2027, season_name="2027/2028")])
		self.assertEqual((out["upcoming_count"], out["overdue_count"]), (0, 0))

	def test_progress_is_not_behind_on_a_month_still_to_come(self):
		self.assertFalse(api._is_month_passed("January", TODAY, 2026, "2026/2027"))
		self.assertFalse(api._is_month_passed("February", TODAY, None, "2026/2027"))
		self.assertTrue(api._is_month_passed("October", TODAY, 2026, "2026/2027"))


class TestItemRates(unittest.TestCase):
	def test_valuation_rate_when_never_purchased(self):
		rows = [frappe._dict(name="A", last_purchase_rate=0, valuation_rate=40.5),
			frappe._dict(name="B", last_purchase_rate=12, valuation_rate=99)]
		with mock.patch.object(frappe, "get_all", return_value=rows):
			self.assertEqual(api.item_rates(["A", "B"]), {"A": 40.5, "B": 12})
		self.assertEqual(api.item_rates([]), {})


class TestStockPanel(unittest.TestCase):
	def test_stock_lists_the_programmes_products(self):
		prog = frappe.get_all("Fertilizer Programme", filters={"docstatus": 1}, fields=["name", "farm"], limit=1)
		if not prog:
			self.skipTest("no submitted Fertilizer Programme on this site")
		products = set(frappe.get_all("Fertilizer Programme Line", filters={"parent": prog[0].name},
			pluck="fertilizer_product")) - {None, ""}
		if not products:
			self.skipTest("the programme has no lines")
		rows = api.get_stock_levels(farm=prog[0].farm)
		self.assertTrue(rows)
		self.assertTrue(products <= {r["item_code"] for r in rows})
		self.assertTrue(all(r["product"] for r in rows))
