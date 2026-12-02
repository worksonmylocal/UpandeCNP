"""The labour crop nutrition's plans need, and Work Management planning, costing and paying it.

Crop nutrition knows what work its plans make: a fertiliser application on a block in the month its Block
Fertilizer Plan names, and each week a fertigated block is fed, sprayed or drenched by its Fertigation
Programme. Labour norms on Crop Nutrition Planning Settings turn that into a quantity (hectares, trees, kg or
applications) and man-days. Only activities with a norm count as labour; no figures are built in.

Each need is kept as a Crop Nutrition Labour Need, one per farm / block / activity / week (or month), so the app
works alone. When Work Management (WM) is installed and "Send labour needs to Work Management" is on, the same
needs flow into WM exactly the way production's work plans do (upande_production wm_bridge):

    labour need       -> Work Management Planner, through WM's own screen action (wm_planner "submit"), so WM's
                         master-plan cap, rates, backdating and approval rules all apply. One planner per need;
                         a re-sync edits it while WM still treats it as a request, and never duplicates it.
    activity          -> an ERPNext Task under the farm's WM project (Work Management Settings > Farms), found by
                         subject or created once. WM owns its rate; a new Task gets the norm's daily target.
    master plan       -> WM pulls: work_management.labour_sources calls wm_labour_demand() (the
                         `work_management_labour_sources` hook) so a master plan can be raised with what crop
                         nutrition will need. CNP never writes a master plan.
    WM -> CNP         -> pull(): the planner's state, quantity, person-days and cost, and the actuals recorded on
                         it (person-days, cost, confirmed, paid), read back for crop nutrition's pages.

WM refusals (no approved master plan line, farm without a project, ...) become the need's note, never a failed
plan submit. Nothing here imports work_management at module load.

Three settings shape what is sent (Crop Nutrition Planning Settings, Labour):

    Monthly rounds in Work Management  One week: a plan's month becomes a planner over one Monday-Sunday week, the
                                       Nth whose Monday is in the month (Week of the month), or this week when that
                                       one has passed and the month has not. Whole month: the month, from today.
                                       A re-sync moves a planner WM still treats as a request to the new dates.
    Follow production's labour mode    On: sent only while production sends its own labour to WM (wm_bridge.active:
                                       WM installed and Upande Production Settings > Labour mode is "Automatic"); with
                                       "Built-in only" the needs stay here, noted. Off: CNP's own switch decides.
    Planned person-days                Round up / to nearest / keep decimals: each need's person-days (quantity /
                                       daily target) as shown here and as set on its planner. WM works the figure
                                       out itself on every planner submit, so CNP sets it straight after.
"""

import json
import math

import frappe
from frappe import _
from frappe.utils import add_days, cint, flt, get_first_day, get_last_day, getdate, now_datetime, today

SETTINGS = "Crop Nutrition Planning Settings"
NEED = "Crop Nutrition Labour Need"
PLAN = "Block Fertilizer Plan"
UNIT = "Production Unit"
PLANNER = "Work Management Planner"
ACTUALS = "Work Management Actuals"
TAG = "Work Management: "

FERTILISER = "Fertiliser application"
FERTIGATION = "Fertigation"
FOLIAR = "Foliar spray"
DRENCH = "Drench / spray"
ACTIVITIES = (FERTILISER, FERTIGATION, FOLIAR, DRENCH)
ONE_WEEK, WHOLE_MONTH = "One week", "Whole month"
ROUND_UP, ROUND_NEAREST, KEEP_DECIMALS = "Round up to whole days", "Round to nearest", "Keep decimals"
GATE_NOTE = "Production's labour mode is "
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
	"November", "December"]


# -- settings --------------------------------------------------------------------------------------------------


def settings() -> frappe._dict:
	doc = frappe.get_cached_doc(SETTINGS)
	enabled = doc.get("labour_to_work_management")
	follow = doc.get("labour_follow_production")
	week = doc.get("labour_round_week")
	return frappe._dict(
		enabled=1 if enabled is None else cint(enabled),
		horizon_weeks=cint(doc.get("labour_horizon_weeks")) or 4,
		monthly_rounds=doc.get("labour_monthly_rounds") or ONE_WEEK,
		round_week=min(max(cint(week) if week not in (None, "") else 1, 1), 4),
		follow_production=1 if follow is None else cint(follow),
		person_days=doc.get("labour_person_days") or ROUND_UP,
		norms=[frappe._dict({k: r.get(k) for k in ("activity", "application_method", "basis", "man_days_per_unit",
			"uom", "wm_activity")}) for r in doc.get("labour_norms") or [] if r.get("activity")],
	)


def wm_installed() -> bool:
	return "work_management" in frappe.get_installed_apps()


def production_mode():
	"""Production's Labour mode (Upande Production Settings), with production's own default when never set."""
	try:
		from upande_production.production.logic import labour as production_labour

		return production_labour.setting("labour_mode")
	except Exception:
		return None


def production_sends() -> bool:
	"""Whether production sends its own labour to WM: exactly its bridge's test (WM installed, mode Automatic)."""
	try:
		return bool(_bridge().active())
	except Exception:
		return False


def wm_active(conf=None) -> bool:
	"""Whether crop nutrition sends its needs to WM now: WM installed, CNP's switch on, and (when following
	production) production sending its own labour there."""
	conf = conf or settings()
	return wm_installed() and bool(conf.enabled) and (not conf.follow_production or production_sends())


def gate_note(conf=None):
	"""Why nothing is sent although WM is installed and CNP's switch is on: production keeps its labour itself."""
	conf = conf or settings()
	if wm_installed() and conf.enabled and conf.follow_production and not production_sends():
		return _("{0}{1}: not sent").format(GATE_NOTE, production_mode() or _("not set"))
	return None


def rule(conf=None) -> dict:
	"""The rule in force, for the Labour page."""
	conf = conf or settings()
	mode = production_mode()
	sends = wm_active(conf)
	if not wm_installed():
		text = _("Work Management is not installed: the needs are kept in crop nutrition.")
	elif not conf.enabled:
		text = _("Sending to Work Management is off in crop nutrition's settings: the needs are kept here.")
	elif conf.follow_production:
		text = _("Following production's labour mode ({0}): {1}").format(mode or _("not set"),
			_("the needs go to Work Management.") if sends else _("the needs are kept here, not sent."))
	else:
		text = _("Crop nutrition's own switch decides (production's labour mode, {0}, is not followed): the needs "
			"go to Work Management.").format(mode or _("not set"))
	return {"follow_production": bool(conf.follow_production), "production_mode": mode, "enabled": bool(conf.enabled),
		"sends": sends, "text": text, "monthly_rounds": conf.monthly_rounds,
		"round_week": conf.round_week if conf.monthly_rounds == ONE_WEEK else None,
		"person_days": effective_rounding(conf)}


# -- person-days ------------------------------------------------------------------------------------------------


def decimals_note():
	"""Why "Keep decimals" cannot be kept, or None: WM's planner must hold decimal person-days."""
	if not wm_installed() or not frappe.db.exists("DocType", PLANNER):
		return None
	df = frappe.get_meta(PLANNER).get_field("person_days")
	if df and df.fieldtype not in ("Float", "Currency", "Percent"):
		return _("Keep decimals is not available: Work Management's planner keeps person-days as whole numbers "
			"(its Mandays field is {0}).").format(df.fieldtype)
	return None


def effective_rounding(conf=None):
	how = (conf or settings()).person_days
	return ROUND_UP if how == KEEP_DECIMALS and decimals_note() else how


def round_days(x, how=ROUND_UP) -> float:
	"""Person-days as the setting has them. Pure: "Keep decimals" keeps two, as WM does."""
	x = flt(x)
	if how == KEEP_DECIMALS:
		return flt(x, 2)
	if how == ROUND_NEAREST:
		return float(math.floor(x + 0.5 + 1e-9))
	return float(math.ceil(x - 1e-9))


def norm_for(norms, activity, method=None):
	"""The norm for an activity: the row for its method, else the activity's row with no method."""
	rows = [n for n in norms or [] if n.activity == activity]
	return next((n for n in rows if method and n.application_method == method), None) \
		or next((n for n in rows if not n.application_method), None)


def quantity(basis, area=0, trees=0, kg=0, applications=1) -> float:
	return flt({"Area (ha)": area, "Trees": trees, "Kg applied": kg, "Applications": applications}.get(basis))


# -- periods ---------------------------------------------------------------------------------------------------


def week_bounds(d):
	d = getdate(d)
	monday = add_days(d, -d.weekday())
	return getdate(monday), getdate(add_days(monday, 6))


def window(frm=None, to=None, weeks=None):
	"""[Monday, Sunday] covering frm..to; by default this week and the settings' horizon."""
	frm = getdate(frm or today())
	to = getdate(to) if to else add_days(frm, 7 * (weeks or settings().horizon_weeks) - 1)
	return week_bounds(frm)[0], week_bounds(to)[1]


def round_dates(month, how=ONE_WEEK, week=1, on=None):
	"""The days a plan's month is planned over in WM. Whole month: the month. One week: Monday to Sunday of the
	`week`th week whose Monday is in the month; when that week is over and the month is not, the current week."""
	first, last = getdate(get_first_day(month)), getdate(get_last_day(month))
	if how == WHOLE_MONTH:
		return first, last
	monday = getdate(add_days(first, (7 - first.weekday()) % 7 + 7 * (min(max(cint(week), 1), 4) - 1)))
	sunday = getdate(add_days(monday, 6))
	now = getdate(on or today())
	if sunday < now <= last:
		return week_bounds(now)
	return monday, sunday


def iso_label(d):
	y, w, _d = getdate(d).isocalendar()
	return f"{y}-W{w:02d}"


def _plan_year(plan):
	"""The calendar year of the plan's round: its application_year, else its season (utils/season.py)."""
	from upandecnp.upandecnp.utils.season import round_year

	return round_year(plan.get("application_month"), plan.get("application_year"), plan.get("season"))


# -- what the plans need -----------------------------------------------------------------------------------------


def _need(farm, block, section, activity, period, start, end, qty, norm, source, method=None):
	return frappe._dict(
		key=f"{farm}|{block}|{activity}|{period}", farm=farm, block=block, section=section, activity=activity,
		method=method or None, period=period, from_date=getdate(start), to_date=getdate(end),
		quantity=flt(qty), basis=norm.basis, uom=norm.uom or None, wm_activity=(norm.wm_activity or activity).strip(),
		man_days=flt(qty) * flt(norm.man_days_per_unit), sources=[source], daily_target=_daily_target(norm))


def _daily_target(norm):
	"""Units one person does in a day: the inverse of the norm (what WM calls the activity's daily target)."""
	per = flt(norm.man_days_per_unit)
	return round(1 / per, 4) if per > 0 else 0


def plan_needs(frm, to, norms, farm=None, block=None, conf=None):
	"""Fertiliser applications: one need per submitted Block Fertilizer Plan in a month overlapping frm..to, dated
	over the days the monthly-rounds setting gives (round_dates). The key stays the month."""
	frm, to = getdate(frm), getdate(to)
	conf = conf or frappe._dict(monthly_rounds=WHOLE_MONTH, round_week=1)
	filters = {"docstatus": 1}
	if farm:
		filters["farm"] = farm
	if block:
		filters["block"] = block
	plans = frappe.get_all(PLAN, filters=filters, fields=["name", "block", "farm", "section", "application_month",
		"application_year", "season", "tree_count", "total_kg_required", "fertilizer_programme",
		"fertilizer_product_name"])
	methods = {}
	units = {}
	out = []
	for p in plans:
		if p.application_month not in MONTHS:
			continue
		start = getdate(f"{_plan_year(p)}-{MONTHS.index(p.application_month) + 1:02d}-01")
		end = get_last_day(start)
		if end < frm or start > to:
			continue
		if p.fertilizer_programme not in methods:
			fp = frappe.db.get_value("Fertilizer Programme", p.fertilizer_programme, ["programme_type", "micro_method"],
				as_dict=True) or {}
			methods[p.fertilizer_programme] = fp.get("micro_method") if fp.get("programme_type") == "Micro" else None
		method = methods[p.fertilizer_programme]
		norm = norm_for(norms, FERTILISER, method)
		if not norm:
			continue
		if p.block not in units:
			units[p.block] = frappe.db.get_value(UNIT, p.block, ["farm", "parent_production_unit", "area_ha",
				"plant_count"], as_dict=True) or frappe._dict()
		u = units[p.block]
		qty = quantity(norm.basis, area=u.area_ha, trees=p.tree_count or u.plant_count, kg=p.total_kg_required)
		if qty <= 0:
			continue
		days_from, days_to = round_dates(start, conf.monthly_rounds, conf.round_week)
		out.append(_need(p.farm or u.farm, p.block, p.section or u.parent_production_unit, FERTILISER,
			start.strftime("%Y-%m"), days_from, days_to, qty, norm,
			{"doctype": PLAN, "name": p.name, "label": p.fertilizer_product_name or p.name}, method))
	return out


def _open_cycle(unit):
	return frappe.db.get_value("Production Crop Cycle", {"unit": unit, "status": ("not in", ["Closed", "Cancelled"])},
		["name", "variety", "start_date", "cycle_no"], as_dict=True, order_by="start_date desc")


def crop_week(start, monday):
	"""Week N of a cycle covers days [(N-1)*7, N*7) from its start (production's rule); None before it starts."""
	start, monday = getdate(start), getdate(monday)
	if add_days(monday, 6) < start:
		return None
	return (max(monday, start) - start).days // 7 + 1


def row_for(rows, cycle_no, week):
	kind = "First cycle" if cint(cycle_no) <= 1 else "Later cycles"
	for r in rows:
		if r.get("cycle") and r.get("cycle") != kind:
			continue
		lo = cint(r.get("week_from"))
		hi = cint(r.get("week_to")) or lo
		if lo <= week <= hi:
			return r
	return None


def row_activities(row):
	"""What a fertigation row asks to be done in its weeks."""
	out = []
	if (row.get("base_feeding") or "").strip() or flt(row.get("ec")) or flt(row.get("irrigation_dry")) \
			or flt(row.get("irrigation_wet")):
		out.append(FERTIGATION)
	if (row.get("foliar") or "").strip():
		out.append(FOLIAR)
	if (row.get("drench_spray") or "").strip():
		out.append(DRENCH)
	return out


def fertigation_needs(frm, to, norms, farm=None, block=None):
	"""Fertigation, foliar and drench work: per fertigated block and ISO week in frm..to, from the row of its
	programme that covers the block's crop week."""
	from upandecnp.upandecnp.doctype.fertigation_programme.fertigation_programme import programme_for

	if not any(n.activity in (FERTIGATION, FOLIAR, DRENCH) for n in norms or []):
		return []
	sections = frappe.get_all("Fertigation Programme", filters={"is_active": 1}, pluck="section", distinct=True)
	if not sections:
		return []
	filters = {"is_group": 0, "status": ("!=", "Retired"), "crop": ("in", sections)}
	if farm:
		filters["farm"] = farm
	if block:
		filters["name"] = block
	units = frappe.get_all(UNIT, filters=filters, fields=["name", "farm", "crop", "parent_production_unit", "area_ha",
		"plant_count"])
	mondays = []
	d = getdate(frm)
	while d <= getdate(to):
		mondays.append(week_bounds(d)[0])
		d = add_days(week_bounds(d)[0], 7)
	rows_of = {}
	out = []
	for u in units:
		cyc = _open_cycle(u.name)
		if not cyc or not cyc.start_date:
			continue
		prog = programme_for(u.crop, cyc.variety, u.farm)
		if not prog:
			continue
		if prog not in rows_of:
			rows_of[prog] = frappe.get_all("Fertigation Programme Row", filters={"parent": prog,
				"parenttype": "Fertigation Programme"}, fields=["cycle", "week_from", "week_to", "stage", "ec",
				"irrigation_dry", "irrigation_wet", "base_feeding", "foliar", "drench_spray"], order_by="idx")
		for monday in mondays:
			week = crop_week(cyc.start_date, monday)
			row = week and row_for(rows_of[prog], cyc.cycle_no, week)
			if not row:
				continue
			for activity in row_activities(row):
				norm = norm_for(norms, activity)
				if not norm:
					continue
				qty = quantity(norm.basis, area=u.area_ha, trees=u.plant_count)
				if qty <= 0:
					continue
				out.append(_need(u.farm, u.name, u.parent_production_unit, activity, iso_label(monday), monday,
					add_days(monday, 6), qty, norm, {"doctype": "Fertigation Programme", "name": prog,
					"label": _("crop week {0}").format(week) + (f" · {row.stage}" if row.get("stage") else "")}))
	return out


def merge(rows):
	"""One need per key: quantities and man-days added, sources kept. Pure."""
	out = {}
	for r in rows:
		cur = out.get(r.key)
		if not cur:
			out[r.key] = frappe._dict(r, sources=list(r.sources))
			continue
		cur.quantity = flt(cur.quantity) + flt(r.quantity)
		cur.man_days = flt(cur.man_days) + flt(r.man_days)
		cur.sources += [s for s in r.sources if s not in cur.sources]
	return sorted(out.values(), key=lambda r: (str(r.from_date), r.farm or "", r.block or "", r.activity))


def needs(frm, to, farm=None, block=None, conf=None):
	conf = conf or settings()
	return merge(plan_needs(frm, to, conf.norms, farm, block, conf) + fertigation_needs(frm, to, conf.norms, farm, block))


# -- the ledger ---------------------------------------------------------------------------------------------------


def _record(n):
	name = frappe.db.get_value(NEED, {"need_key": n.key})
	doc = frappe.get_doc(NEED, name) if name else frappe.new_doc(NEED)
	values = {"need_key": n.key, "farm": n.farm, "block": n.block, "section": n.section, "activity": n.activity,
		"method": n.method, "period": n.period, "from_date": n.from_date, "to_date": n.to_date,
		"quantity": round(flt(n.quantity), 4), "basis": n.basis, "uom": n.uom, "man_days": round(flt(n.man_days), 4),
		"sources": json.dumps(n.sources, default=str)}
	changed = not name or any(str(doc.get(k) or "") != str(v or "") for k, v in values.items())
	if changed:
		doc.update(values)
		doc.flags.ignore_permissions = True
		doc.save()
	return doc, changed


def sync(frm=None, to=None, farm=None, block=None, push_to_wm=True) -> dict:
	"""Bring the needs over frm..to (snapped to whole weeks) in line with the plans, then with WM. Idempotent:
	a need that stopped being needed drops to zero (and its planner goes while WM still treats it as a request)."""
	conf = settings()
	frm, to = window(frm, to, conf.horizon_weeks)
	found = needs(frm, to, farm, block, conf)
	docs, keys = [], set()
	for n in found:
		doc, _changed = _record(n)
		doc._daily_target = n.daily_target
		docs.append(doc)
		keys.add(n.key)
	filters = {"from_date": ("<=", to), "to_date": (">=", frm), "quantity": (">", 0)}
	if farm:
		filters["farm"] = farm
	if block:
		filters["block"] = block
	gone = []
	for name in frappe.get_all(NEED, filters=filters, pluck="name"):
		doc = frappe.get_doc(NEED, name)
		if doc.need_key in keys:
			continue
		doc.db_set({"quantity": 0, "man_days": 0}, update_modified=True)
		doc._daily_target = 0
		gone.append(doc)
	out = {"window": [str(frm), str(to)], "needs": len(docs), "man_days": round(sum(flt(d.man_days) for d in docs), 2),
		"dropped": len(gone), "sent": 0, "notes": []}
	gated = push_to_wm and gate_note(conf)
	if gated:
		out["gated"] = gated
		now = getdate(today())
		for doc in docs + gone:
			if getdate(doc.to_date) < now and not doc.wm_planner:
				continue
			note = gated + (_(" (planner {0} stays in Work Management as it is)").format(doc.wm_planner)
				if doc.wm_planner else "")
			if doc.wm_note != note:
				doc.db_set("wm_note", note, update_modified=False)
	elif push_to_wm and not wm_active(conf):
		for doc in docs + gone:
			if (doc.wm_note or "").startswith(GATE_NOTE):
				doc.db_set("wm_note", None, update_modified=False)
	if push_to_wm and wm_active(conf):
		now = getdate(today())
		for doc in docs + gone:
			if getdate(doc.to_date) < now and not doc.wm_planner:
				continue  # over before it was ever sent: nothing for WM to plan
			note = push(doc, conf)
			if doc.wm_planner and not note:
				out["sent"] += 1
			if note:
				out["notes"].append(f"{doc.block} {doc.activity} {doc.period}: {note}")
	return out


# -- into Work Management -------------------------------------------------------------------------------------------


def _bridge():
	from upande_production.production.logic import wm_bridge

	return wm_bridge


def task_for(subject, farm, uom=None, daily_target=0):
	"""The WM activity (Task) for a CNP activity on a farm: a Task of that subject under the farm's WM project,
	else a new one. WM owns the rate; only a new Task, or one with no target yet, takes the norm's target."""
	b = _bridge()
	project = b.project_for(farm)
	task = frappe.db.get_value("Task", {"project": project, "subject": subject})
	if not task:
		doc = frappe.get_doc({"doctype": "Task", "subject": subject, "project": project,
			"custom_daily_target": daily_target or 0, "custom_uom": uom or None})
		doc.flags.ignore_permissions = True
		prev = frappe.flags.get("wm_rate_sync")
		frappe.flags.wm_rate_sync = True  # WM's own flag: no rate period starting today for a new Task
		try:
			doc.insert()
		finally:
			frappe.flags.wm_rate_sync = prev
		return doc.name
	cur = frappe.db.get_value("Task", task, ["custom_daily_target", "custom_uom"], as_dict=True)
	fill = {}
	if daily_target and not flt(cur.custom_daily_target):
		fill["custom_daily_target"] = daily_target
	if uom and not cur.custom_uom:
		fill["custom_uom"] = uom
	if fill:
		frappe.db.set_value("Task", task, fill, update_modified=False)
	return task


def _planner_dates(doc):
	"""The planner's days: the need's, from today when it has started. None when it is over."""
	start, end, now = getdate(doc.from_date), getdate(doc.to_date), getdate(today())
	if end < now:
		return None
	return max(start, now), end


def upsert_planner(doc, conf=None):
	"""Create or update the planner for one need. Returns (planner, note)."""
	b = _bridge()
	cur = doc.wm_planner and frappe.db.get_value(PLANNER, doc.wm_planner,
		["name", "workflow_state", "quantity", "task", "block_section", "farm", "from_date", "to_date"], as_dict=True)
	qty = round(flt(doc.quantity), 4)
	if qty <= 0:
		return drop_planner(doc, cur)
	norm = norm_for((conf or settings()).norms, doc.activity, doc.method) or frappe._dict(uom=doc.uom)
	target = getattr(doc, "_daily_target", 0) or (_daily_target(norm) if norm.get("man_days_per_unit") else 0)
	task = task_for((norm.get("wm_activity") or doc.activity).strip(), doc.farm, doc.uom, target)
	block = b.warehouse_for(doc.block)
	conf = conf or settings()
	dates = _planner_dates(doc)
	if cur:
		# in place: ends with the need and starts inside it (a planner made mid-period starts on that day)
		in_place = getdate(cur.to_date) == getdate(doc.to_date) and getdate(doc.from_date) <= getdate(cur.from_date)
		same = abs(flt(cur.quantity) - qty) < 1e-6 and cur.task == task and cur.block_section == block \
			and cur.farm == doc.farm
		if cur.workflow_state not in b.PLANNER_EDITABLE:
			# past a request WM's dates are its own: only a different amount of work is worth a note
			if same:
				return cur.name, None
			return cur.name, _("planner {0} is {1} for {2}; crop nutrition now needs {3}. Revise it in Work "
				"Management.").format(cur.name, cur.workflow_state, flt(cur.quantity), qty)
		same = same and (in_place or not dates)
		if same and cur.workflow_state != "Rejected":
			set_person_days(cur.name, conf)
			return cur.name, None
		start, end = dates if dates and not in_place else (cur.from_date, cur.to_date)
	else:
		if not dates:
			return None, _("this period is over; nothing was sent.")
		start, end = dates
	submit_now = b.may("planner_submit")
	out = b.call("planner", "submit", farm=doc.farm, block=block, task=task, quantity=qty, from_date=str(start),
		to_date=str(end), plan=cur.name if cur else None, submit_now=1 if submit_now else None)
	if out.get("error"):
		raise b.WMError(TAG + str(out.error))
	set_person_days(out.name, conf)
	note = None if submit_now else _("planner {0} is a draft: somebody holding {1} must submit it for approval in "
		"Work Management.").format(out.name, b.stage_role("planner_submit"))
	return out.name, note


def set_person_days(planner, conf=None):
	"""Put the planner's person-days (WM: quantity / daily target) as the setting has them, while WM still treats
	it as a request. WM recomputes them on each submit, so this runs after every one."""
	p = frappe.db.get_value(PLANNER, planner, ["quantity", "daily_target", "person_days", "workflow_state"],
		as_dict=True)
	if not p or p.workflow_state not in _bridge().PLANNER_EDITABLE or flt(p.daily_target) <= 0:
		return
	want = round_days(flt(p.quantity) / flt(p.daily_target), effective_rounding(conf))
	if abs(flt(p.person_days) - want) > 1e-6:
		frappe.db.set_value(PLANNER, planner, "person_days", want, update_modified=False)


def drop_planner(doc, cur=None):
	"""A need that went: delete its planner while WM still treats it as a request (and nobody is assigned)."""
	b = _bridge()
	if not cur:
		return None, None
	if cur.workflow_state in b.PLANNER_EDITABLE and not frappe.db.exists(b.ASSIGNER, {"planner_request": cur.name}):
		frappe.delete_doc(PLANNER, cur.name, ignore_permissions=True, force=True)
		return None, None
	return cur.name, _("no longer needed, but planner {0} is {1}. Close or cancel it in Work Management.").format(
		cur.name, cur.workflow_state)


def push(doc, conf=None):
	"""Send one need to WM. A refusal becomes the need's note, never an exception. Returns the note."""
	sp = "cnp_wm_" + frappe.generate_hash(length=8)
	frappe.db.savepoint(sp)
	try:
		name, note = upsert_planner(doc, conf)
	except Exception as e:
		frappe.db.rollback(save_point=sp)
		frappe.clear_last_message()
		if not isinstance(e, frappe.ValidationError):
			frappe.log_error(title="upandecnp: Work Management planner")
		name, note = doc.wm_planner, (str(e) or e.__class__.__name__)
	if note and not note.startswith(TAG):
		note = TAG + note
	task = frappe.db.get_value(PLANNER, name, "task") if name else None
	values = {"wm_planner": name, "wm_task": task or doc.wm_task, "wm_note": note, "last_synced": now_datetime()}
	values.update(pull(frappe._dict(doc.as_dict(), wm_planner=name)))
	doc.db_set(values, update_modified=False)
	return note


# -- back from Work Management ----------------------------------------------------------------------------------------


def pull(doc) -> dict:
	"""What WM has on a need's planner: its state and plan, and the work recorded against it. Read-only."""
	empty = {"wm_state": None, "planned_qty": 0, "planned_person_days": 0, "planned_cost": 0, "actual_qty": 0,
		"actual_person_days": 0, "actual_cost": 0, "confirmed_cost": 0, "paid_cost": 0}
	if not doc.get("wm_planner") or not wm_installed() or not frappe.db.exists("DocType", PLANNER):
		return empty
	p = frappe.db.get_value(PLANNER, doc.wm_planner, ["workflow_state", "quantity", "person_days", "total_cost"],
		as_dict=True)
	if not p:
		return dict(empty, wm_state=_("Deleted in Work Management"))
	terminal = _bridge().terminal(ACTUALS)
	a = frappe.db.sql("""select coalesce(sum(e.actual_quantity), 0) qty, count(e.name) days,
			coalesce(sum(e.amount), 0) cost,
			coalesce(sum(case when a.workflow_state = %(t)s then e.amount else 0 end), 0) confirmed,
			coalesce(sum(case when e.paid = 1 then e.amount else 0 end), 0) paid
		from `tabWork Actuals Employee` e join `tabWork Management Actuals` a on a.name = e.parent
		where a.planner_request = %(p)s and a.docstatus < 2 and e.parenttype = 'Work Management Actuals'""",
		{"p": doc.wm_planner, "t": terminal}, as_dict=True)[0]
	return {"wm_state": p.workflow_state, "planned_qty": flt(p.quantity), "planned_person_days": flt(p.person_days),
		"planned_cost": flt(p.total_cost), "actual_qty": flt(a.qty), "actual_person_days": flt(a.days),
		"actual_cost": flt(a.cost), "confirmed_cost": flt(a.confirmed), "paid_cost": flt(a.paid)}


def refresh(frm=None, to=None, farm=None) -> int:
	"""Store WM's latest figures on the needs that have a planner (the daily run and the manual send do this)."""
	filters = {"wm_planner": ("is", "set")}
	if frm or to:
		frm, to = window(frm, to)
		filters.update({"from_date": ("<=", to), "to_date": (">=", frm)})
	if farm:
		filters["farm"] = farm
	n = 0
	for doc in frappe.get_all(NEED, filters=filters, fields=["name", "wm_planner"]):
		frappe.db.set_value(NEED, doc.name, dict(pull(doc), last_synced=now_datetime()), update_modified=False)
		n += 1
	return n


def summary(farm=None, frm=None, to=None) -> dict:
	"""Planned against actual labour over a window, for crop nutrition's pages: totals, by activity, by week, and
	each need. Live from WM when it is installed (nothing is written)."""
	conf = settings()
	frm, to = window(frm, to, conf.horizon_weeks)
	filters = {"from_date": ("<=", to), "to_date": (">=", frm), "quantity": (">", 0)}
	if farm:
		filters["farm"] = farm
	rows = frappe.get_list(NEED, filters=filters, fields=["name", "farm", "block", "section", "activity", "method",
		"period", "from_date", "to_date", "quantity", "basis", "uom", "man_days", "wm_planner", "wm_note"],
		order_by="from_date asc, block asc", limit_page_length=0)
	keys = ("man_days", "planned_person_days", "planned_cost", "actual_person_days", "actual_cost", "confirmed_cost",
		"paid_cost")
	totals = dict.fromkeys(keys, 0.0)
	by_activity, by_period = {}, {}
	how = effective_rounding(conf)
	for r in rows:
		r.update(pull(r))
		r.man_days_exact = flt(r.man_days)
		r.man_days = round_days(r.man_days, how)
		for bucket in (totals, by_activity.setdefault(r.activity, dict.fromkeys(keys, 0.0)),
				by_period.setdefault(r.period, dict.fromkeys(keys, 0.0))):
			for k in keys:
				bucket[k] += flt(r.get(k))
	return {
		"window": [str(frm), str(to)], "wm_installed": wm_installed(), "wm_active": wm_active(conf),
		"rule": rule(conf), "has_norms": bool(conf.norms), "totals": totals,
		"by_activity": [dict(v, activity=k) for k, v in sorted(by_activity.items())],
		"by_period": [dict(v, period=k) for k, v in sorted(by_period.items())],
		"rows": rows,
	}


# -- Work Management's master plan asks what crop nutrition will need ----------------------------------------------------


def wm_labour_demand(farm, period_from, period_to):
	"""`work_management_labour_sources` hook: crop nutrition's labour on a farm over a master plan's period, one row
	per WM activity in the shape of a master plan line ({task, work_qty, man_days, uom, ...}). The Task is found or
	created under the farm's project so the line can be added; nothing else is written."""
	conf = settings()
	how = effective_rounding(conf)
	out = {}
	for n in needs(getdate(period_from), getdate(period_to), farm=farm, conf=conf):
		start, end = max(getdate(n.from_date), getdate(period_from)), min(getdate(n.to_date), getdate(period_to))
		if end < start:
			continue
		task = task_for(n.wm_activity, farm, n.uom, n.daily_target)
		row = out.setdefault(task, {"task": task, "task_subject": n.wm_activity, "work_qty": 0.0, "man_days": 0.0,
			"uom": n.uom, "source": "Crop Nutrition", "detail": {}})
		row["work_qty"] += flt(n.quantity)
		row["man_days"] += round_days(n.man_days, how)
		row["detail"][n.activity] = row["detail"].get(n.activity, 0) + 1
	for row in out.values():
		row["work_qty"], row["man_days"] = round(row["work_qty"], 4), round(row["man_days"], 4)
		row["detail"] = ", ".join(_("{0}: {1} block-periods").format(k, v) for k, v in sorted(row["detail"].items()))
	return sorted(out.values(), key=lambda r: r["task_subject"])


# -- triggers ------------------------------------------------------------------------------------------------------------


def _quietly(fn, *args, **kwargs):
	"""Labour is a side effect of planning: it never stops a plan being submitted or cancelled."""
	try:
		return fn(*args, **kwargs)
	except Exception:
		frappe.log_error(title="upandecnp: labour sync")


def _plan_window(doc):
	if doc.application_month not in MONTHS:
		return None
	start = getdate(f"{_plan_year(doc)}-{MONTHS.index(doc.application_month) + 1:02d}-01")
	return get_first_day(start), get_last_day(start)


def on_plan_change(doc, method=None):
	"""doc_events: Block Fertilizer Plan on_submit / on_cancel. Re-syncs that block's month."""
	win = _plan_window(doc)
	if win:
		_quietly(sync, win[0], win[1], block=doc.block)


def on_fertigation_update(doc, method=None):
	"""doc_events: Fertigation Programme on_update. Re-syncs the horizon for the programme's farm (or all)."""
	_quietly(sync, farm=doc.farm or None)


def scheduled_sync():
	"""Daily: roll the horizon forward and bring WM's figures back."""
	sync()
	if wm_installed():
		refresh()
	frappe.db.commit()


@frappe.whitelist(methods=["POST"])
def send_to_work_management(farm=None, from_date=None, to_date=None):
	"""The manual "send labour to Work Management": sync the window now and refresh WM's figures."""
	if not ({"System Manager", "CNP Farm Manager", "CNP Agronomist"} & set(frappe.get_roles())):
		frappe.throw(_("Only a CNP farm manager or agronomist can send labour to Work Management."),
			frappe.PermissionError)
	out = sync(from_date, to_date, farm=farm or None)
	if wm_installed():
		refresh(from_date, to_date, farm or None)
	return out
