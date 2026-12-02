"""Crop nutrition's labour: what its plans need, kept as Crop Nutrition Labour Need, and Work Management
planning, costing and paying it (upandecnp.upandecnp.labour).

TestLabourRules is pure. TestLabourNeeds builds a block with a fertigation programme and a Block Fertilizer Plan
and runs with "Send labour needs to Work Management" off, so it needs no Work Management at all; it rolls back.
TestLabourIntoWorkManagement runs the whole chain through WM's own screen actions and is skipped when WM is not
installed. WM commits in places (adding crew), so its fixtures are committed and removed in tearDownClass.
"""

import unittest

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, get_first_day, get_last_day, getdate, today

from upandecnp.upandecnp import labour

WM = "work_management" in frappe.get_installed_apps()
MONTH = labour.MONTHS[getdate(today()).month - 1]
YEAR = getdate(today()).year
APPROVE = {"Pending Farm Manager": "act_fm_approve", "Pending HR Head": "act_hr_approve", "Pending GM": "act_gm_approve"}


def _make(doctype, **kw):
	doc = frappe.get_doc({"doctype": doctype, **kw})
	doc.flags.ignore_permissions = True
	doc.insert()
	return doc


def _drop(doctype, names):
	for n in names:
		if not frappe.db.exists(doctype, n):
			continue
		if frappe.db.get_value(doctype, n, "docstatus") == 1:
			frappe.db.set_value(doctype, n, "docstatus", 2, update_modified=False)
		frappe.delete_doc(doctype, n, force=True, ignore_permissions=True)


def _settings(**values):
	doc = frappe.get_single(labour.SETTINGS)
	for k, v in values.items():
		doc.set(k, v)
	doc.flags.ignore_permissions = True
	doc.save()
	frappe.clear_document_cache(labour.SETTINGS, labour.SETTINGS)


def _settings_snapshot():
	"""The labour settings as they are, a never-saved value as its field default (not 0)."""
	doc = frappe.get_single(labour.SETTINGS)
	meta = frappe.get_meta(labour.SETTINGS)

	def value(f):
		v = doc.get(f)
		return meta.get_field(f).default if v is None else v

	return {"labour_to_work_management": value("labour_to_work_management"),
		"labour_horizon_weeks": value("labour_horizon_weeks"),
		"labour_norms": [{k: r.get(k) for k in ("activity", "application_method", "basis", "man_days_per_unit", "uom",
			"wm_activity")} for r in doc.get("labour_norms") or []]}


def _block_fixtures(tag, company, warehouse=None, area=2):
	"""A farm, a crop section and a block of `area` ha on it."""
	for dt, name, extra in (("Farm Type", "Has Blocks", {"name": "Has Blocks"}),):
		if not frappe.db.exists(dt, name):
			_make(dt, **extra)
	farm = _make("Farm", farm_name=f"CNPL Farm {tag}", company=company, abbreviation=f"L{tag}",
		farm_type=[{"farm_type": "Has Blocks"}])
	crop = _make("Production Section", crop_name=f"CNPL Crop {tag}", crop_key=f"cnpl-{tag.lower()}",
		unit_label="Block", yield_uom="Kg")
	wh = warehouse and _make("Warehouse", warehouse_name=f"CNPL Block {tag}", company=company, custom_farm=farm.name)
	unit = _make("Production Unit", unit_name=f"CNPL-{tag}", crop=crop.name, farm=farm.name, unit_type="Orchard Block",
		company=company, area_ha=area, **({"warehouse": wh.name} if wh else {}))
	return farm, crop, wh, unit


def _plan(unit, kg=100):
	item = frappe.db.get_value("Item", {"is_stock_item": 1, "disabled": 0}, "name")
	doc = frappe.get_doc({"doctype": labour.PLAN, "fertilizer_programme": "_CNPL no programme", "season": str(YEAR),
		"block": unit.name, "fertilizer_product": item, "application_month": MONTH, "application_year": YEAR,
		"total_kg_required": kg, "status": "Planned"})
	doc.flags.ignore_permissions = True
	doc.flags.ignore_links = True  # the programme is not what is under test
	doc.insert()
	doc.submit()
	return doc


class TestLabourRules(unittest.TestCase):
	def test_norm_for_prefers_the_method_row(self):
		norms = [frappe._dict(activity=labour.FERTILISER, application_method=None, basis="Area (ha)", man_days_per_unit=1),
			frappe._dict(activity=labour.FERTILISER, application_method="Foliar Spray", basis="Area (ha)",
				man_days_per_unit=0.2)]
		self.assertEqual(labour.norm_for(norms, labour.FERTILISER, "Foliar Spray").man_days_per_unit, 0.2)
		self.assertEqual(labour.norm_for(norms, labour.FERTILISER, "Broadcast").man_days_per_unit, 1)
		self.assertEqual(labour.norm_for(norms, labour.FERTILISER).man_days_per_unit, 1)
		self.assertIsNone(labour.norm_for(norms, labour.FOLIAR))

	def test_quantity_follows_the_basis(self):
		self.assertEqual(labour.quantity("Area (ha)", area=2.5, trees=100, kg=40), 2.5)
		self.assertEqual(labour.quantity("Trees", area=2.5, trees=100, kg=40), 100)
		self.assertEqual(labour.quantity("Kg applied", area=2.5, trees=100, kg=40), 40)
		self.assertEqual(labour.quantity("Applications"), 1)
		self.assertEqual(labour.quantity("Nonsense", area=3), 0)
		self.assertEqual(labour._daily_target(frappe._dict(man_days_per_unit=0.25)), 4)
		self.assertEqual(labour._daily_target(frappe._dict(man_days_per_unit=0)), 0)

	def test_crop_week_and_programme_row(self):
		start = getdate("2026-12-02")  # a Wednesday
		self.assertIsNone(labour.crop_week(start, "2026-11-23"))
		self.assertEqual(labour.crop_week(start, "2026-11-30"), 1)
		self.assertEqual(labour.crop_week(start, "2026-12-14"), 2)
		rows = [{"cycle": "First cycle", "week_from": 1, "week_to": 2, "ec": 1.2},
			{"cycle": "Later cycles", "week_from": 1, "week_to": 2, "foliar": "Zn"},
			{"cycle": "", "week_from": 3, "week_to": 0, "drench_spray": "Ca"}]
		self.assertEqual(labour.row_for(rows, 1, 2)["ec"], 1.2)
		self.assertEqual(labour.row_for(rows, 2, 1)["foliar"], "Zn")
		self.assertEqual(labour.row_for(rows, 4, 3)["drench_spray"], "Ca")  # blank cycle: any; week_to blank: one week
		self.assertIsNone(labour.row_for(rows, 1, 4))
		self.assertEqual(labour.row_activities(rows[0]), [labour.FERTIGATION])
		self.assertEqual(labour.row_activities({"base_feeding": "CAN", "foliar": " ", "drench_spray": "Ca"}),
			[labour.FERTIGATION, labour.DRENCH])

	def test_merge_adds_up_one_key(self):
		a = frappe._dict(key="k", from_date="2026-12-01", farm="F", block="B", activity="A", quantity=2, man_days=1,
			sources=[{"name": "p1"}])
		b = frappe._dict(a, quantity=3, man_days=1.5, sources=[{"name": "p2"}])
		c = frappe._dict(a, key="k2", sources=[{"name": "p3"}])
		out = labour.merge([a, b, c])
		self.assertEqual(len(out), 2)
		k = next(r for r in out if r.key == "k")
		self.assertEqual((k.quantity, k.man_days, len(k.sources)), (5, 2.5, 2))
		self.assertEqual(len(a.sources), 1)  # the inputs are left alone

	def test_wm_side_merges_sources_by_task(self):
		if not WM:
			self.skipTest("Work Management is not installed")
		from work_management.labour_sources import merge

		out = merge([{"task": "T1", "task_subject": "Spray", "work_qty": 2, "man_days": 1, "source": "A"},
			{"task": "T1", "work_qty": 3, "man_days": 2, "source": "B"}, {"task": None, "work_qty": 9}])
		self.assertEqual(len(out), 1)
		self.assertEqual((out[0]["work_qty"], out[0]["man_days"], len(out[0]["sources"])), (5, 3, 2))


class TestLabourNeeds(IntegrationTestCase):
	"""Crop nutrition alone: the needs are worked out and kept, and re-syncing changes nothing."""

	def setUp(self):
		frappe.set_user("Administrator")
		company = frappe.defaults.get_global_default("company") or frappe.db.get_value("Company", {}, "name")
		tag = frappe.generate_hash(length=4).upper()
		self.farm, self.crop, _wh, self.unit = _block_fixtures(tag, company, area=2)
		monday = labour.week_bounds(today())[0]
		_make("Production Crop Cycle", unit=self.unit.name, start_date=add_days(monday, -14), cycle_no=1, status="Active")
		_make("Fertigation Programme", section=self.crop.name, is_active=1, rows=[
			{"cycle": "First cycle", "week_from": 1, "week_to": 2, "ec": 1.2, "base_feeding": "CAN"},
			{"cycle": "First cycle", "week_from": 3, "week_to": 8, "ec": 1.6, "base_feeding": "CAN", "foliar": "Zn"}])
		_settings(labour_to_work_management=0, labour_horizon_weeks=2, labour_norms=[
			{"activity": labour.FERTILISER, "basis": "Area (ha)", "man_days_per_unit": 0.5},
			{"activity": labour.FERTIGATION, "basis": "Applications", "man_days_per_unit": 0.25},
			{"activity": labour.FOLIAR, "basis": "Area (ha)", "man_days_per_unit": 0.2}])

	def tearDown(self):
		frappe.db.rollback()
		frappe.clear_document_cache(labour.SETTINGS, labour.SETTINGS)

	def _needs(self):
		return {r.need_key: r for r in frappe.get_all(labour.NEED, filters={"block": self.unit.name},
			fields=["name", "need_key", "activity", "period", "quantity", "man_days", "wm_planner"])}

	def test_needs_from_plans_and_fertigation_are_kept_once(self):
		monday = labour.week_bounds(today())[0]
		plan = _plan(self.unit)  # its submit syncs the block's month
		month_key = f"{self.farm.name}|{self.unit.name}|{labour.FERTILISER}|{getdate(today()).strftime('%Y-%m')}"
		self.assertIn(month_key, self._needs())

		out = labour.sync(today(), add_days(monday, 13), block=self.unit.name)
		self.assertEqual(out["sent"], 0)  # sending is off
		needs = self._needs()
		need = needs[month_key]
		self.assertEqual((need.quantity, need.man_days), (2, 1))  # 2 ha at 0.5 man-days a hectare
		for week in (monday, add_days(monday, 7)):  # crop weeks 3 and 4: fed and sprayed
			fed = needs[f"{self.farm.name}|{self.unit.name}|{labour.FERTIGATION}|{labour.iso_label(week)}"]
			sprayed = needs[f"{self.farm.name}|{self.unit.name}|{labour.FOLIAR}|{labour.iso_label(week)}"]
			self.assertEqual((fed.quantity, fed.man_days), (1, 0.25))
			self.assertEqual((sprayed.quantity, sprayed.man_days), (2, 0.4))
		self.assertFalse(any(r.wm_planner for r in needs.values()))

		# again: the same records, nothing added
		labour.sync(today(), add_days(monday, 13), block=self.unit.name)
		self.assertEqual({k: (r.name, r.quantity) for k, r in self._needs().items()},
			{k: (r.name, r.quantity) for k, r in needs.items()})

		# the summary reads them back
		s = labour.summary(self.farm.name, today(), add_days(monday, 13))
		self.assertAlmostEqual(s["totals"]["man_days"], 1 + 2 * (0.25 + 0.4))
		self.assertEqual({r["activity"] for r in s["by_activity"]}, {labour.FERTILISER, labour.FERTIGATION, labour.FOLIAR})

		# a cancelled plan is no longer needed
		plan.cancel()
		self.assertEqual(self._needs()[month_key].quantity, 0)

	def test_no_norm_no_labour(self):
		_settings(labour_norms=[])
		_plan(self.unit)
		labour.sync(today(), add_days(today(), 13), block=self.unit.name)
		self.assertEqual(self._needs(), {})


class TestLabourIntoWorkManagement(IntegrationTestCase):
	"""Crop nutrition's labour planned in WM through WM's own actions, and WM's actuals read back."""

	@classmethod
	def setUpClass(cls):
		super().setUpClass()
		if not WM:
			raise unittest.SkipTest("Work Management is not installed")
		from upande_production.production.logic import wm_bridge

		cls.b = wm_bridge
		frappe.set_user("Administrator")
		cls.original = _settings_snapshot()
		cls.addClassCleanup(cls._restore_settings)
		cls.company = frappe.defaults.get_global_default("company") or frappe.db.get_value("Company", {}, "name")
		if not frappe.db.exists("Employment Type", "Task Worker"):
			_make("Employment Type", employee_type_name="Task Worker")
		tag = cls.tag = frappe.generate_hash(length=4).upper()
		cls.subject = f"CNPL Fertiliser {tag}"
		_settings(labour_to_work_management=1, labour_norms=[{"activity": labour.FERTILISER, "basis": "Area (ha)",
			"man_days_per_unit": 0.5, "uom": "Hectare", "wm_activity": cls.subject}])
		cls.farm, cls.crop, cls.wh, cls.unit = _block_fixtures(tag, cls.company, warehouse=True, area=2)
		cls.project = _make("Project", project_name=f"CNPL Project {tag}", company=cls.company)
		cls.wm_farm_row = _make("WM Farm", parent="Work Management Settings", parenttype="Work Management Settings",
			parentfield="farms", farm=cls.farm.name, project=cls.project.name, idx=999)
		frappe.clear_document_cache("Work Management Settings", "Work Management Settings")
		cls.emps = [_make("Employee", first_name=f"CNPL{tag}{i}", gender="Male", date_of_birth="1990-01-01",
			date_of_joining="2020-01-01", company=cls.company, employment_type="Task Worker",
			custom_farm=cls.farm.name) for i in range(1)]
		# the activity, its WM rate, and the approved budget the planner draws on
		cls.task = labour.task_for(cls.subject, cls.farm.name, "Hectare", 2)
		frappe.db.set_value("Task", cls.task, "custom_rate", 100)
		start = get_first_day(today())
		cls.mp = _make("Work Management Master Plan", farm=cls.farm.name, period_from=add_days(start, -7),
			period_to=add_days(get_last_day(today()), 7), company=cls.company,
			activities=[{"task": cls.task, "work_qty": 100, "rate": 100, "cost": 10000, "consultant_state": "OK"}])
		frappe.db.set_value("Work Management Master Plan", cls.mp.name, "workflow_state", "Approved")
		frappe.db.commit()

	@classmethod
	def _restore_settings(cls):
		frappe.db.rollback()
		_settings(**cls.original)
		frappe.db.commit()

	@classmethod
	def tearDownClass(cls):
		frappe.set_user("Administrator")
		b = cls.b
		planners = frappe.get_all(b.PLANNER, filters={"farm": cls.farm.name}, pluck="name")
		assigners = frappe.get_all(b.ASSIGNER, filters={"planner_request": ("in", planners or [""])}, pluck="name")
		actuals = frappe.get_all(b.ACTUALS, filters={"assignment": ("in", assigners or [""])}, pluck="name")
		frappe.db.delete(labour.NEED, {"farm": cls.farm.name})
		_drop(labour.PLAN, frappe.get_all(labour.PLAN, filters={"block": cls.unit.name}, pluck="name"))
		for dt, names in ((b.ACTUALS, actuals), (b.ASSIGNER, assigners), (b.PLANNER, planners),
				("Work Management Master Plan", [cls.mp.name])):
			_drop(dt, names)
		_drop("Task", frappe.get_all("Task", filters={"project": cls.project.name}, pluck="name"))
		frappe.db.delete("WM Farm", {"name": cls.wm_farm_row.name})
		frappe.clear_document_cache("Work Management Settings", "Work Management Settings")
		for doc in (cls.unit, cls.crop, *cls.emps, cls.wh, cls.project, cls.farm):
			frappe.delete_doc(doc.doctype, doc.name, force=True, ignore_permissions=True)
		for cc in frappe.get_all("Cost Center", filters={"cost_center_name": ("like", f"%{cls.tag}%")},
				pluck="name", order_by="lft desc"):
			frappe.delete_doc("Cost Center", cc, force=True, ignore_permissions=True)
		frappe.db.commit()
		super().tearDownClass()

	def _need(self):
		return frappe.get_doc(labour.NEED, {"farm": self.farm.name, "activity": labour.FERTILISER})

	def _approve_actuals(self, name):
		for _i in range(4):
			state = frappe.db.get_value(self.b.ACTUALS, name, "workflow_state")
			if state not in APPROVE:
				break
			out = self.b.call("actuals", APPROVE[state], name=name, quality_score="1")
			self.assertFalse(out.get("error"), out)
		return frappe.db.get_value(self.b.ACTUALS, name, "workflow_state")

	def test_plan_submit_plans_it_in_wm_and_actuals_come_back(self):
		plan = _plan(self.unit)
		frappe.db.commit()
		need = self._need()
		self.assertTrue(need.wm_planner, need.wm_note)
		p = frappe.get_doc(self.b.PLANNER, need.wm_planner)
		self.assertEqual((p.farm, p.block_section, p.task, p.quantity), (self.farm.name, self.wh.name, self.task, 2))
		self.assertEqual(p.master_plan, self.mp.name)
		self.assertEqual((getdate(p.from_date), getdate(p.to_date)),
			(max(get_first_day(today()), getdate(today())), getdate(get_last_day(today()))))
		self.assertEqual((p.daily_target, p.rate, p.total_cost), (2, 100, 200))
		self.assertEqual(need.planned_cost, 200)
		self.assertEqual(need.wm_task, self.task)

		# re-sending changes nothing; a bigger block edits the same planner
		labour.send_to_work_management(self.farm.name, today(), get_last_day(today()))
		self.assertEqual(frappe.db.count(self.b.PLANNER, {"farm": self.farm.name}), 1)
		frappe.db.set_value("Production Unit", self.unit.name, "area_ha", 3)
		labour.sync(get_first_day(today()), get_last_day(today()), block=self.unit.name)
		frappe.db.commit()
		self.assertEqual(self._need().wm_planner, p.name)
		self.assertEqual(frappe.db.get_value(self.b.PLANNER, p.name, "quantity"), 3)
		self.assertEqual(frappe.db.count(self.b.PLANNER, {"farm": self.farm.name}), 1)

		# the master plan sees what crop nutrition will need on the farm, in its own line shape
		demand = labour.wm_labour_demand(self.farm.name, get_first_day(today()), get_last_day(today()))
		self.assertEqual([(r["task"], r["work_qty"], r["man_days"]) for r in demand], [(self.task, 3, 1.5)])
		from work_management.labour_sources import collect

		line = next(r for r in collect(self.farm.name, get_first_day(today()), get_last_day(today()))
			if r["task"] == self.task)
		self.assertEqual((line["work_qty"], line["rate"], line["cost"]), (3, 100, 300))
		self.assertEqual(line["sources"][0]["source"], "Crop Nutrition")

		# WM approves, assigns, records and confirms the work; crop nutrition reads it back. WM sizes the crew of a
		# month-long 3 ha plan at 2 ha a day to one person a day, and submits only completed work, so one worker's day
		# covers the 3 ha (over the daily target, with a reason).
		out = self.b.call("planner", "approve", name=p.name)
		self.assertFalse(out.get("error"), out)
		asg = self.b.ensure_assignment(p.name, [self.emps[0].name], override_reason="test: no scanner")
		rows = f"{self.emps[0].name}~{today()}~3"
		out = self.b.call("actuals", "act_submit", assignment=asg, rows=rows, submit_now=1, att_override=1,
			qty_reason="test: no scanner")
		self.assertFalse(out.get("error") or out.get("submit_blocked"), out)
		self.assertEqual(self._approve_actuals(out.name), self.b.terminal(self.b.ACTUALS))
		frappe.db.commit()
		amounts = sum(frappe.get_all("Work Actuals Employee", filters={"parent": out.name}, pluck="amount"))
		self.assertGreater(amounts, 0)
		self.assertEqual(labour.refresh(farm=self.farm.name), 1)
		need = self._need()
		self.assertEqual((need.actual_qty, need.actual_person_days, need.wm_state), (3, 1, "Approved"))
		self.assertEqual((need.actual_cost, need.confirmed_cost, need.paid_cost), (amounts, amounts, 0))
		s = labour.summary(self.farm.name, get_first_day(today()), get_last_day(today()))
		self.assertEqual((s["totals"]["planned_cost"], s["totals"]["actual_cost"]), (300, amounts))
		self.assertTrue(s["wm_active"])

		# cancelled in crop nutrition after the work started: WM keeps its planner, and the need says so
		plan.reload()
		plan.cancel()
		frappe.db.commit()
		need = self._need()
		self.assertEqual((need.quantity, need.wm_planner), (0, p.name))
		self.assertIn("no longer needed", need.wm_note)
