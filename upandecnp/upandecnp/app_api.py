"""The API of the Crop Nutrition app (/nutrition_app), in production's envelope: every endpoint answers with
its data or {"error": msg}, and an error rolls the request back. Built on the older api.py functions, which
keep serving the field phone; this module only adds what the React app needs around them.
"""

import functools

import frappe
from frappe import _
from frappe.utils import cint, flt

from upandecnp.upandecnp import api as cnp
from upandecnp.upandecnp import production

SETTINGS = "Crop Nutrition Planning Settings"
MANAGE_ROLES = {"System Manager", "CNP Farm Manager"}
SAVEPOINT = "cnp_app_call"


def run(fn):
	"""Envelope: the function's dict, or {"error": msg} with the transaction rolled back."""
	@functools.wraps(fn)
	def wrapper(*args, **kwargs):
		# Back to a savepoint, not the whole transaction: what the call did is undone, what came before it stays
		# (the same thing in a request; in a test it keeps the fixtures).
		frappe.db.savepoint(SAVEPOINT)
		try:
			out = fn(*args, **kwargs)
			return out if isinstance(out, dict) else {"data": out}
		except frappe.PermissionError as e:
			frappe.db.rollback(save_point=SAVEPOINT)
			return {"error": str(e) or _("You do not have permission to do that.")}
		except frappe.ValidationError as e:
			frappe.db.rollback(save_point=SAVEPOINT)
			return {"error": frappe.utils.strip_html(str(e)) or _("That could not be saved.")}
	return wrapper


def _can_manage():
	return bool(MANAGE_ROLES & set(frappe.get_roles()))


@frappe.whitelist(methods=["POST"])
@run
def get_bootstrap():
	"""Who is looking and what they may see: the farms that plan crop nutrition (scoped to the user's farm
	roles), the production sections using it, the seasons with programmes, and whether settings can be edited."""
	farms = [f.name for f in production.active_farms()]
	allowed = {f.name if hasattr(f, "name") else f for f in (cnp.get_farms() or [])}
	if allowed:
		farms = [f for f in farms if f in allowed]
	sections = []
	if frappe.db.has_column("Production Section", "uses_crop_nutrition"):
		sections = frappe.get_all("Production Section", filters={"uses_crop_nutrition": 1, "enabled": 1},
			fields=["name", "crop_key", "accent_color"], order_by="sort_order asc, name asc")
	return {
		"farms": farms,
		"sections": sections,
		"seasons": [s for s in (cnp.get_seasons() or []) if s != "All Seasons"],
		"can_manage": _can_manage(),
		"production_url": "/production_app",
		"wm_installed": "work_management" in frappe.get_installed_apps(),
	}


@frappe.whitelist(methods=["POST"])
@run
def get_overview(farm=None, season=None):
	"""The season at a glance: plans and progress, cost against budget, what is due and what is overdue."""
	return {
		"summary": cnp.get_dashboard_summary(season=season, farm=farm),
		"kpis": cnp.get_manager_kpis(season=season, farm=farm),
		"due": cnp.get_upcoming_and_overdue(farm=farm),
	}


# -- settings -------------------------------------------------------------------------------------------

SETTING_FIELDS = ("upcoming_alert_days", "variance_threshold_pct", "require_programme_approval", "scope_farm",
	"season_start_month", "labour_to_work_management", "labour_horizon_weeks", "labour_monthly_rounds", "labour_round_week",
	"labour_follow_production", "labour_person_days", "lookup_pubchem")
INT_FIELDS = ("upcoming_alert_days", "require_programme_approval", "labour_to_work_management", "labour_horizon_weeks",
	"labour_round_week", "labour_follow_production", "lookup_pubchem")
NEW_LABOUR_FIELDS = ("labour_monthly_rounds", "labour_round_week", "labour_follow_production", "labour_person_days")
NORM_FIELDS = ("activity", "application_method", "basis", "man_days_per_unit", "uom", "wm_activity")


def _options(doctype, fieldname):
	"""A Select field's choices, as the doctype has them (so the app offers exactly what the form does)."""
	df = frappe.get_meta(doctype).get_field(fieldname)
	return [o for o in (df.options or "").split("\n") if o] if df else []


@frappe.whitelist(methods=["POST"])
@run
def get_settings():
	from upandecnp.upandecnp import labour

	doc = frappe.get_single(SETTINGS)
	meta = frappe.get_meta(SETTINGS)
	return {
		**{f: doc.get(f) for f in SETTING_FIELDS},
		# a labour option never saved reads as what labour.settings() applies: its field default
		**{f: (cint(meta.get_field(f).default) if f in INT_FIELDS else meta.get_field(f).default)
			for f in NEW_LABOUR_FIELDS if doc.get(f) in (None, "")},
		"farms": [{k: r.get(k) for k in ("farm", "is_active", "farm_manager", "warehouse", "default_profile", "external_farm_code")}
			for r in doc.get("farms") or []],
		"programme_approvers": [{"approver": r.approver, "title": r.title} for r in doc.get("programme_approvers") or []],
		"labour_norms": [{k: r.get(k) for k in NORM_FIELDS} for r in doc.get("labour_norms") or []],
		"choices": {
			**{f: _options(SETTINGS, f) for f in ("season_start_month", "labour_monthly_rounds", "labour_person_days")},
			**{f: _options("Crop Nutrition Labour Norm", f) for f in ("activity", "application_method", "basis")},
		},
		"wm_installed": "work_management" in frappe.get_installed_apps(),
		# "Keep decimals" needs Work Management's planner to hold decimal person-days; why not, when it cannot
		"keep_decimals_note": labour.decimals_note(),
		"production_labour_mode": labour.production_mode(),
		"can_manage": _can_manage(),
	}


@frappe.whitelist(methods=["POST"])
@run
def save_settings(data):
	"""Save the settings the app edits. Only what `data` carries changes."""
	if not _can_manage():
		frappe.throw(_("Only a CNP Farm Manager can change the crop nutrition settings."), frappe.PermissionError)
	data = frappe.parse_json(data) if isinstance(data, str) else (data or {})
	doc = frappe.get_single(SETTINGS)
	for f in SETTING_FIELDS:
		if f in data:
			v = data[f]
			if f == "labour_round_week" and v in (None, ""):
				v = 1
			doc.set(f, cint(v) if f in INT_FIELDS else (flt(v) if f == "variance_threshold_pct" else (v or None)))
	if "farms" in data:
		doc.set("farms", [{k: r.get(k) for k in ("farm", "is_active", "farm_manager", "warehouse", "default_profile", "external_farm_code")}
			for r in data["farms"] or [] if r.get("farm")])
	if "programme_approvers" in data:
		doc.set("programme_approvers", [{"approver": r.get("approver"), "title": r.get("title")}
			for r in data["programme_approvers"] or [] if r.get("approver")])
	if "labour_norms" in data:
		doc.set("labour_norms", [{k: (flt(r.get(k)) if k == "man_days_per_unit" else (r.get(k) or None))
			for k in NORM_FIELDS} for r in data["labour_norms"] or [] if r.get("activity")])
	doc.save()
	return get_settings.__wrapped__()


# -- lists: one page per record type, every record opening in the app's modal ------------------------------
# doctype -> (fields listed, fields searched, farm field, order). frappe.get_list applies the same permission
# rules as the desk (the farm-role scoping included), so a page shows exactly what the desk list would.
LISTS = {
	"Fertilizer Programme": (["name", "farm", "season", "scope_type", "scope_section", "scope_block", "programme_type", "crop", "docstatus", "workflow_state", "modified"], ["name", "season"], "farm", "modified desc"),
	"Block Fertilizer Plan": (["name", "block", "section", "season", "application_month", "fertilizer_product_name", "total_kg_required", "status", "progress", "fertilizer_programme"], ["name", "block", "fertilizer_product_name", "fertilizer_programme"], "farm", "modified desc"),
	"Fertilizer Application": (["name", "application_date", "block", "applied_in_full", "fertilizer_product_name", "planned_quantity_kg", "actual_quantity_applied_kg", "variance_kg", "supervisor_name", "docstatus"], ["name", "block", "fertilizer_product_name", "supervisor_name"], "farm", "application_date desc"),
	"Fertilizer Store Request": (["name", "request_date", "block", "fertilizer_product_name", "quantity_requested_kg", "status", "docstatus"], ["name", "block", "fertilizer_product_name"], "farm", "modified desc"),
	"Correction Request": (["name", "requested_on", "request_type", "block", "fertilizer_product_name", "original_quantity", "corrected_quantity", "requester_name", "status"], ["name", "block", "requester_name"], "farm", "modified desc"),
	"Fertilizer Budget": (["name", "season", "fertilizer_programme", "total_budget_ksh", "total_actual", "total_variance_ksh", "cost_per_ha_budget", "cost_per_ha_actual", "docstatus"], ["name", "season", "fertilizer_programme"], "farm", "modified desc"),
	"Leaf Analysis": (["name", "block", "section", "season", "sampling_date", "laboratory", "docstatus"], ["name", "block", "season", "laboratory"], "farm", "sampling_date desc"),
	"Nutrition Calendar": (["name", "farm", "season", "modified"], ["name", "season"], "farm", "modified desc"),
	"Nutrition Profile": (["name", "crop_name", "section", "field_crop", "item"], ["name", "crop_name", "section"], None, "crop_name asc"),
	"Leaf Analysis Norm": (["name", "crop", "nutrient", "low", "high", "midpoint", "unit"], ["crop", "nutrient"], None, "crop asc, nutrient asc"),
	"Fertigation Programme": (["name", "title", "section", "variety", "farm", "is_active", "modified"], ["title", "section", "variety"], "farm", "section asc, variety asc"),
	"Fertilizer Product": (["name", "product_name", "product_code", "nutrient", "item_group", "disabled"], ["name", "product_name", "product_code"], None, "product_name asc"),
	# The store requests crop nutrition raises are the site's own Material Requests (Material Issue), told apart by
	# the plan they carry; they are approved and issued by the stores in the desk.
	"Material Request": (["name", "transaction_date", "custom_block_fertilizer_plan", "custom_fertilizer_programme", "status", "workflow_state", "per_ordered", "docstatus"], ["name", "custom_block_fertilizer_plan"], "custom_farm", "transaction_date desc, creation desc"),
}
# Rows of these doctypes are only the ones crop nutrition made.
BASE_FILTERS = {"Material Request": {"custom_block_fertilizer_plan": ("is", "set")}}


@frappe.whitelist(methods=["POST"])
@run
def list_records(doctype, farm=None, search=None, start=0, limit=50):
	"""Rows of one record type for its page: {rows, total, can_create}. Only the doctypes in LISTS."""
	if doctype not in LISTS:
		frappe.throw(_("{0} is not listed here.").format(doctype), frappe.PermissionError)
	frappe.has_permission(doctype, "read", throw=True)
	fields, searched, farm_field, order = LISTS[doctype]
	meta = frappe.get_meta(doctype)
	fields = [f for f in fields if f in ("name", "docstatus", "modified") or meta.has_field(f)]
	filters = {farm_field: farm} if farm and farm_field and meta.has_field(farm_field) else {}
	for f, v in (BASE_FILTERS.get(doctype) or {}).items():
		if not meta.has_field(f):
			return {"rows": [], "total": 0, "can_create": False, "submittable": bool(meta.is_submittable)}
		filters[f] = v
	or_filters = {f: ("like", f"%{search}%") for f in searched if f == "name" or meta.has_field(f)} if search else None
	rows = frappe.get_list(doctype, filters=filters, or_filters=or_filters, fields=fields, order_by=order,
		start=cint(start), page_length=min(cint(limit) or 50, 500))
	total = len(frappe.get_list(doctype, filters=filters, or_filters=or_filters, pluck="name", limit_page_length=0)) if search or filters else frappe.db.count(doctype)
	_with_production(doctype, rows)
	return {"rows": rows, "total": total, "can_create": bool(frappe.has_permission(doctype, "create")),
		"submittable": bool(meta.is_submittable)}


# -- production's context on every page: where each block stands (production.context) ------------------------
# Each row of a record about a block gains ctx_* columns from production: the block's and section's names, the
# variety growing there, its area and plants, the open cycle's stage and week, and the labour on it lately.

def _ctx_columns(c):
	lab = c.get("labour") or {}
	return {"ctx_block": c.get("unit_name"), "ctx_section": c.get("section_name"), "ctx_variety": c.get("variety"),
		"ctx_area_ha": c.get("area_ha"), "ctx_plants": c.get("plant_count"), "ctx_stage": c.get("current_stage"),
		"ctx_week": c.get("cycle_week"), "ctx_labour_days": lab.get("person_days")}


def _block_context(rows, key="block"):
	ctx = production.context([r.get(key) for r in rows if r.get(key)])
	for r in rows:
		r.update(_ctx_columns(ctx.get(r.get(key)) or {}))


def _scope_area(farm, section=None, block=None):
	"""(blocks, hectares) a programme covers, from production's units."""
	filters = {"is_group": 0, "status": ("!=", "Retired")}
	if block:
		filters["name"] = block
	elif section:
		filters["parent_production_unit"] = section
	elif farm:
		filters["farm"] = farm
	else:
		return 0, 0
	rows = frappe.get_all("Production Unit", filters=filters, fields=["area_ha"])
	return len(rows), round(sum(flt(r.area_ha) for r in rows), 2)


def _growing(section, variety=None, farm=None):
	"""(blocks, hectares) of a production section (and variety, farm) with an open crop cycle."""
	filters = {"crop": section, "status": ("in", ["Active", "Harvesting"])}
	if variety:
		filters["variety"] = variety
	units = set(frappe.get_all("Production Crop Cycle", filters=filters, pluck="unit"))
	if farm and units:
		units = set(frappe.get_all("Production Unit", filters={"name": ("in", list(units)), "farm": farm}, pluck="name"))
	if not units:
		return 0, 0
	return len(units), round(sum(flt(a) for a in frappe.get_all("Production Unit", filters={"name": ("in", list(units))}, pluck="area_ha")), 2)


def _nutrition_sections():
	"""Production sections with "Uses crop nutrition" on, or None when the flag is not in use (then all are)."""
	if not frappe.db.has_column("Production Section", "uses_crop_nutrition"):
		return None
	return set(frappe.get_all("Production Section", filters={"uses_crop_nutrition": 1}, pluck="name")) or None


def _cnp_block_names(farm=None):
	"""The blocks crop nutrition plans for: a farm's (or every farm's) blocks in the sections using it."""
	names = production.block_names(farm=farm)
	sections = _nutrition_sections()
	if sections is None or not names:
		return names
	return frappe.get_all("Production Unit", filters={"name": ("in", names), "crop": ("in", list(sections))}, pluck="name",
		order_by="unit_name asc")


def _with_production(doctype, rows):
	"""Production's figures on a page's rows, by what the record is about."""
	if not rows:
		return
	if doctype in ("Block Fertilizer Plan", "Fertilizer Application", "Fertilizer Store Request", "Correction Request", "Leaf Analysis"):
		_block_context(rows)
	if doctype == "Fertilizer Application":
		names = [r.name for r in rows]
		n = dict(frappe.db.sql("""select parent, count(*) from `tabFertilizer Application Applicator`
			where parenttype = 'Fertilizer Application' and parent in %s group by parent""", (tuple(names),)))
		for r in rows:
			r["applicators"] = n.get(r.name, 0)
	elif doctype == "Fertilizer Programme":
		for r in rows:
			scope = r.get("scope_type")
			r["ctx_blocks"], r["ctx_area_ha"] = _scope_area(r.get("farm"), r.get("scope_section") if scope == "Section" else None,
				r.get("scope_block") if scope == "Block" else None)
	elif doctype == "Fertigation Programme":
		for r in rows:
			r["ctx_blocks"], r["ctx_area_ha"] = _growing(r.get("section"), r.get("variety"), r.get("farm")) if r.get("section") else (0, 0)
	elif doctype == "Material Request":
		plans = {p.name: p for p in frappe.get_all("Block Fertilizer Plan",
			filters={"name": ("in", [r.get("custom_block_fertilizer_plan") for r in rows if r.get("custom_block_fertilizer_plan")] or [""])},
			fields=["name", "block", "fertilizer_product_name", "application_month", "total_kg_required"])}
		qty = dict(frappe.db.sql("""select parent, sum(qty) from `tabMaterial Request Item` where parenttype = 'Material Request'
			and parent in %s group by parent""", (tuple(r.name for r in rows),)))
		for r in rows:
			p = plans.get(r.get("custom_block_fertilizer_plan")) or frappe._dict()
			r.update(block=p.block, fertilizer_product_name=p.fertilizer_product_name, application_month=p.application_month,
				planned_kg=p.total_kg_required, qty=flt(qty.get(r.name)), state=r.get("workflow_state") or r.get("status"))
		_block_context(rows)


@frappe.whitelist(methods=["POST"])
@run
def list_blocks(farm=None, season=None):
	"""Production's blocks as crop nutrition sees them, with where each stands in production today (stage, week,
	labour) and in crop nutrition this season (plans applied, last application, last leaf analysis). Blocks are
	kept in production and are read-only here."""
	frappe.has_permission("Production Unit", "read", throw=True)
	rows = production.blocks(names=_cnp_block_names(farm))
	names = [b.name for b in rows]
	ctx = production.context(names)
	plans, last_app, last_leaf = {}, {}, {}
	if names and frappe.has_permission("Block Fertilizer Plan", "read"):
		f = {"block": ("in", names), "docstatus": 1}
		if season:
			f["season"] = season
		for p in frappe.get_list("Block Fertilizer Plan", filters=f, fields=["block", "status"], limit_page_length=0):
			c = plans.setdefault(p.block, {"plans": 0, "applied": 0})
			c["plans"] += 1
			c["applied"] += 1 if p.status in ("Applied", "Verified") else 0
	if names and frappe.has_permission("Fertilizer Application", "read"):
		for a in frappe.get_list("Fertilizer Application", filters={"block": ("in", names), "docstatus": 1},
				fields=["block", "application_date"], order_by="application_date asc", limit_page_length=0):
			last_app[a.block] = a.application_date
	if names and frappe.has_permission("Leaf Analysis", "read"):
		for a in frappe.get_list("Leaf Analysis", filters={"block": ("in", names), "docstatus": ("<", 2), "sampling_date": ("is", "set")},
				fields=["block", "sampling_date"], order_by="sampling_date asc", limit_page_length=0):
			last_leaf[a.block] = a.sampling_date
	for b in rows:
		c = ctx.get(b.name) or {}
		b.update(current_stage=c.get("current_stage"), cycle_week=c.get("cycle_week"), days_to_harvest=c.get("days_to_harvest"),
			labour_person_days=(c.get("labour") or {}).get("person_days"), section_name=c.get("section_name"),
			plans=(plans.get(b.name) or {}).get("plans", 0), plans_applied=(plans.get(b.name) or {}).get("applied", 0),
			last_application=last_app.get(b.name), last_leaf_analysis=last_leaf.get(b.name))
	return {"rows": rows}


@frappe.whitelist(methods=["POST"])
@run
def list_attendance(farm=None, date=None):
	"""The applicators' attendance marked from the field (production's Casual Labour Attendance)."""
	frappe.has_permission("Casual Labour Attendance", "read", throw=True)
	filters = {"date": date or frappe.utils.today()}
	if farm:
		filters["farm"] = farm
	return {"rows": frappe.get_list("Casual Labour Attendance", filters=filters,
		fields=["name", "employee", "employee_name", "date", "status", "farm", "note", "marked_by"], order_by="employee_name asc",
		limit_page_length=500)}


# -- the programme builder: a programme is made, calculated, signed off and sent to the field from the app ---

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
	"November", "December"]


def _programme(name, perm="read"):
	doc = frappe.get_doc("Fertilizer Programme", name)
	doc.check_permission(perm)
	return doc


def _transitions(doc):
	"""The approval workflow's next actions for this user ([] when approval is off or nothing applies)."""
	from upandecnp.upandecnp.utils.approval import approval_required
	if not approval_required() or not frappe.db.has_column("Fertilizer Programme", "workflow_state"):
		return []
	from frappe.model.workflow import get_transitions
	try:
		return [t.get("action") for t in get_transitions(doc)]
	except frappe.ValidationError:
		return []


def _detail(name):
	from upandecnp.upandecnp.utils.approval import approval_required
	doc = _programme(name)
	out = cnp._build_programme_detail(name)
	crop = frappe.get_cached_doc("Nutrition Profile", doc.crop) if doc.crop else None
	options = []
	for rule in (crop.get("nutrient_rules") if crop else []) or []:
		if rule.product and rule.product not in options:
			options.append(rule.product)
	out.update({
		"scope_type": doc.scope_type, "scope_section": doc.scope_section, "scope_block": doc.scope_block,
		"programme_type": doc.get("programme_type") or "Standard", "single_product": doc.get("single_product"),
		"product_options": options,
		"approval_required": approval_required(),
		"transitions": _transitions(doc) if doc.docstatus == 0 else [],
		"can_write": bool(frappe.has_permission("Fertilizer Programme", "write", doc)),
		"can_delete": bool(frappe.has_permission("Fertilizer Programme", "delete", doc)) and doc.docstatus == 0,
		"can_submit": bool(frappe.has_permission("Fertilizer Programme", "submit", doc)),
	})
	return out


@frappe.whitelist(methods=["POST"])
@run
def get_programme(name):
	"""One programme as the builder shows it: its steps, products, sign-offs and what can be done next."""
	return _detail(name)


@frappe.whitelist(methods=["POST"])
@run
def programme_form(farm=None):
	"""What a new programme is chosen from: the farm's sections and blocks, nutrition profiles, calendars,
	the seasons and the months."""
	return {
		"profiles": frappe.get_list("Nutrition Profile", fields=["name", "crop_name", "section"], order_by="crop_name asc",
			limit_page_length=0),
		"calendars": frappe.get_list("Nutrition Calendar", filters={"farm": farm} if farm else {},
			fields=["name", "farm", "season"], order_by="modified desc", limit_page_length=0),
		"sections": [{"name": s.name, "label": s.section_name} for s in production.sections(farm)] if farm else [],
		"blocks": frappe.get_all("Production Unit", filters={"farm": farm, "is_group": 0, "status": ("!=", "Retired")},
			fields=["name", "unit_name as label", "parent_production_unit as section"], order_by="unit_name asc") if farm else [],
		"default_profile": production.farm_settings(farm).get("default_profile") if farm else None,
		"months": MONTHS,
	}


@frappe.whitelist(methods=["POST"])
@run
def new_programme(data):
	"""Start a draft programme from the builder's form; the steps then run on it."""
	data = frappe.parse_json(data) if isinstance(data, str) else (data or {})
	frappe.has_permission("Fertilizer Programme", "create", throw=True)
	keep = ("farm", "season", "crop", "scope_type", "scope_section", "scope_block", "period_type", "start_month",
		"end_month", "production_calendar")
	doc = frappe.new_doc("Fertilizer Programme")
	doc.update({k: data.get(k) or None for k in keep if data.get(k)})
	doc.programme_type = "Standard"
	doc.scope_type = doc.scope_type or "Entire Farm"
	doc.period_type = doc.period_type or "Full Year"
	doc.insert()
	return {"name": doc.name}


STEPS = ("pull_blocks", "load_products", "set_item", "calculate", "sign", "send", "workflow", "submit", "delete")


@frappe.whitelist(methods=["POST"])
@run
def programme_step(name, step, product=None, item=None, value=None, approver=None, action=None):
	"""Run one step of the builder on a draft programme and answer with the programme as it now stands.
	Every step is the older api.py function the desk used, behind the same permission checks."""
	if step not in STEPS:
		frappe.throw(_("Unknown step {0}.").format(step))
	if step == "sign":
		_programme(name)
		cnp.desk_set_sign_off(name, value, approver)
	elif step == "delete":
		_programme(name, "delete")
		cnp.desk_delete_draft(name)
		return {"deleted": name}
	elif step == "workflow":
		from frappe.model.workflow import apply_workflow
		doc = _programme(name)
		if action not in _transitions(doc):
			frappe.throw(_("{0} is not open to you on this programme.").format(action), frappe.PermissionError)
		apply_workflow(doc, action)
	elif step == "submit":
		doc = _programme(name, "submit")
		if _transitions(doc):
			frappe.throw(_("This programme goes through approval: use the approval actions instead."))
		cnp.desk_submit_programme(name)
	else:
		doc = _programme(name, "write")
		if doc.docstatus != 0:
			frappe.throw(_("Only a draft programme can be changed."))
		if step == "pull_blocks":
			cnp.desk_pull_blocks(name)
		elif step == "load_products":
			cnp.load_programme_products(name, product)
		elif step == "set_item":
			cnp.set_product_item(name, product, item)
		elif step == "calculate":
			cnp.desk_calculate(name)
		elif step == "send":
			cnp.desk_send_for_review(name)
	return _detail(name)


@frappe.whitelist(methods=["POST"])
@run
def product_choices(name, product):
	"""The Items a product can be drawn from, with stock, and the nutrient rule that applies."""
	_programme(name)
	return cnp.get_product_choices(name, product)


@frappe.whitelist(methods=["POST"])
@run
def rate_grid(name):
	"""Kg/ha per block and product, from the calculation, by section."""
	_programme(name)
	return cnp.desk_get_rate_grid(name)


@frappe.whitelist(methods=["POST"])
@run
def save_rates(name, rates):
	"""The agronomist's rate overrides, spread over each block's months as the calendar split them."""
	_programme(name, "write")
	cnp.desk_save_rates(name, rates)
	return _detail(name)


# -- the dashboard: everything recorded and everything coming from production, on one page -----------------

def _safe(fn, *args, **kwargs):
	"""One panel failing (a farm with no calendar, an old site) leaves the rest of the dashboard standing."""
	try:
		return fn(*args, **kwargs)
	except Exception:
		frappe.log_error(title=f"Crop Nutrition dashboard: {fn.__name__}")
		return None


@frappe.whitelist(methods=["POST"])
@run
def get_dashboard(farm=None, season=None):
	"""The panels below the headline figures: month by month, by product, stock, leaf, progress, variance,
	the latest applications and the store requests waiting."""
	season = season or None
	return {
		"monthly": _safe(cnp.get_monthly_breakdown, season=season, farm=farm) or [],
		"products": _safe(cnp.get_product_breakdown, season=season, farm=farm) or [],
		"stock": _safe(cnp.get_stock_levels, farm=farm) or [],
		"leaf": _safe(cnp.get_leaf_deficiency_summary, season=season, farm=farm) or [],
		"progress": _safe(cnp.get_block_progress, farm=farm, season=season) or [],
		"variance": (_safe(cnp.get_variance_alerts, farm=farm, season=season) or [])[:10],
		"recent": _safe(cnp.get_recent_activity, farm=farm) or [],
		"attendance": _attendance_today(farm),
		"weekly": _safe(_weekly_applied, farm) or [],
		"store": _safe(_store_requests, farm),
		"corrections": _safe(_corrections, farm),
		"budgets": _safe(_budgets, farm, season) or [],
		"programmes": _safe(_programme_states, farm, season),
		"leaf_recent": _safe(_leaf_recent, farm, season) or [],
		"fertigation": _safe(_fertigation, farm) or [],
		"production": _safe(_production_panel, farm),
		"plan_vs_applied": _safe(_plan_vs_applied, farm, season) or [],
	}


MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
	"November", "December"]


def _plan_vs_applied(farm, season):
	"""Kg planned and kg applied per application month, in season order (from the season's start month in
	Settings): the block plans of submitted programmes, and the submitted applications made against them."""
	if not frappe.has_permission("Block Fertilizer Plan", "read"):
		return []
	f = {**_farm_filter(farm), "docstatus": 1}
	if season:
		f["season"] = season
	plans = frappe.get_list("Block Fertilizer Plan", filters=f, fields=["name", "application_month", "total_kg_required"],
		limit_page_length=0)
	month_of = {p.name: p.application_month for p in plans}
	planned = {m: 0.0 for m in MONTHS}
	applied = {m: 0.0 for m in MONTHS}
	for p in plans:
		if p.application_month in planned:
			planned[p.application_month] += flt(p.total_kg_required)
	if plans and frappe.has_permission("Fertilizer Application", "read"):
		for a in frappe.get_list("Fertilizer Application", filters={"docstatus": 1, "block_fertilizer_plan": ("in", list(month_of))},
				fields=["block_fertilizer_plan", "actual_quantity_applied_kg"], limit_page_length=0):
			m = month_of.get(a.block_fertilizer_plan)
			if m in applied:
				applied[m] += flt(a.actual_quantity_applied_kg)
	start = frappe.db.get_single_value(SETTINGS, "season_start_month") or "January"
	i = MONTHS.index(start) if start in MONTHS else 0
	order = MONTHS[i:] + MONTHS[:i]
	return [{"month": m[:3], "planned": round(planned[m]), "applied": round(applied[m])}
		for m in order if planned[m] or applied[m]]


@frappe.whitelist(methods=["POST"])
@run
def leaf_vs_norms(farm=None, season=None):
	"""Each block's latest leaf analysis with its readings against the normal range: the range on the result
	where the lab gave one, else the profile's Leaf Analysis Norm."""
	if not frappe.has_permission("Leaf Analysis", "read"):
		return {"blocks": []}
	f = {**_farm_filter(farm), "docstatus": ("<", 2)}
	if season:
		f["season"] = season
	heads = frappe.get_list("Leaf Analysis", filters=f, fields=["name", "block", "crop", "season", "sampling_date",
		"laboratory", "docstatus"], order_by="sampling_date desc, modified desc", limit_page_length=0)
	latest = {}
	for h in heads:
		if h.block and h.block not in latest:
			latest[h.block] = h
	rows = list(latest.values())
	if not rows:
		return {"blocks": []}
	results = frappe.get_all("Leaf Analysis Nutrient Result", filters={"parenttype": "Leaf Analysis",
		"parent": ("in", [r.name for r in rows])}, fields=["parent", "nutrient", "result_value", "unit",
		"normal_range_low", "normal_range_high", "status", "idx"], order_by="idx asc")
	norms = {}
	for n in frappe.get_all("Leaf Analysis Norm", fields=["crop", "nutrient", "low", "high", "unit"]):
		norms[(n.crop, n.nutrient)] = n
	by_parent = {}
	for r in results:
		by_parent.setdefault(r.parent, []).append(r)
	_block_context(rows)
	out = []
	for h in rows:
		readings = []
		for r in by_parent.get(h.name, []):
			norm = norms.get((h.crop, r.nutrient)) or {}
			low = flt(r.normal_range_low) or flt(norm.get("low"))
			high = flt(r.normal_range_high) or flt(norm.get("high"))
			readings.append({"nutrient": r.nutrient, "value": flt(r.result_value), "unit": r.unit or norm.get("unit"),
				"low": low or None, "high": high or None, "status": r.status})
		out.append({"name": h.name, "block": h.block, "block_name": h.get("ctx_block") or h.block, "season": h.season,
			"sampling_date": str(h.sampling_date) if h.sampling_date else None, "laboratory": h.laboratory,
			"submitted": h.docstatus == 1, "section": h.get("ctx_section"), "variety": h.get("ctx_variety"),
			"readings": readings})
	out.sort(key=lambda b: str(b["block_name"]))
	return {"blocks": out}


def _farm_filter(farm, field="farm"):
	return {field: farm} if farm else {}


def _weekly_applied(farm, weeks=12):
	"""Kg applied per week over the last `weeks` weeks (weeks with nothing are kept, at 0)."""
	from frappe.utils import add_days, getdate
	if not frappe.has_permission("Fertilizer Application", "read"):
		return []
	end = getdate(frappe.utils.today())
	monday = add_days(end, -end.weekday())
	start = add_days(monday, -7 * (weeks - 1))
	buckets = {str(add_days(start, 7 * i)): 0.0 for i in range(weeks)}
	for r in frappe.get_list("Fertilizer Application", filters={**_farm_filter(farm), "docstatus": 1,
			"application_date": (">=", start)}, fields=["application_date", "actual_quantity_applied_kg"], limit_page_length=0):
		d = getdate(r.application_date)
		key = str(add_days(d, -d.weekday()))
		if key in buckets:
			buckets[key] += flt(r.actual_quantity_applied_kg)
	return [{"week": k, "kg": round(v, 1)} for k, v in buckets.items()]


def _store_requests(farm):
	"""The Material Requests crop nutrition raised: how many wait on the stores, how many were issued, the latest."""
	if not (frappe.has_permission("Material Request", "read") and frappe.db.has_column("Material Request", "custom_block_fertilizer_plan")):
		return None
	f = {"custom_block_fertilizer_plan": ("is", "set"), "docstatus": ("<", 2)}
	if farm and frappe.db.has_column("Material Request", "custom_farm"):
		f["custom_farm"] = farm
	fields = ["name", "transaction_date", "status", "custom_block_fertilizer_plan", "docstatus"]
	if frappe.db.has_column("Material Request", "workflow_state"):
		fields.append("workflow_state")
	rows = frappe.get_list("Material Request", filters=f, fields=fields, order_by="creation desc", limit_page_length=0)
	issued = sum(1 for r in rows if r.status in ("Issued", "Transferred", "Received"))
	latest = rows[:6]
	_with_production("Material Request", latest)
	return {"total": len(rows), "issued": issued, "waiting": len(rows) - issued - sum(1 for r in rows if r.status in ("Stopped", "Cancelled")),
		"latest": [{k: r.get(k) for k in ("name", "transaction_date", "state", "block", "ctx_block", "fertilizer_product_name", "qty")} for r in latest]}


def _corrections(farm):
	if not frappe.has_permission("Correction Request", "read"):
		return None
	rows = frappe.get_list("Correction Request", filters=_farm_filter(farm), fields=["name", "status", "request_type", "block",
		"fertilizer_product_name", "original_quantity", "corrected_quantity", "requester_name", "requested_on"],
		order_by="requested_on desc", limit_page_length=0)
	counts = {}
	for r in rows:
		counts[r.status or "Pending"] = counts.get(r.status or "Pending", 0) + 1
	pending = [r for r in rows if (r.status or "Pending") == "Pending"][:6]
	return {"counts": counts, "pending": pending}


def _budgets(farm, season):
	if not frappe.has_permission("Fertilizer Budget", "read"):
		return []
	f = {**_farm_filter(farm), "docstatus": ("<", 2)}
	if season:
		f["season"] = season
	return frappe.get_list("Fertilizer Budget", filters=f, fields=["name", "season", "fertilizer_programme", "total_budget_ksh",
		"total_actual", "total_variance_ksh", "cost_per_ha_budget", "cost_per_ha_actual"], order_by="modified desc", limit_page_length=8)


def _programme_states(farm, season):
	"""Programmes by where they stand: draft, in approval, submitted, cancelled."""
	if not frappe.has_permission("Fertilizer Programme", "read"):
		return None
	f = _farm_filter(farm)
	if season:
		f["season"] = season
	fields = ["name", "docstatus"] + (["workflow_state"] if frappe.db.has_column("Fertilizer Programme", "workflow_state") else [])
	out = {}
	for r in frappe.get_list("Fertilizer Programme", filters=f, fields=fields, limit_page_length=0):
		state = {1: "Submitted", 2: "Cancelled"}.get(r.docstatus) or (r.get("workflow_state") or "Draft")
		out[state] = out.get(state, 0) + 1
	return out


def _leaf_recent(farm, season):
	if not frappe.has_permission("Leaf Analysis", "read"):
		return []
	f = {**_farm_filter(farm), "docstatus": ("<", 2)}
	if season:
		f["season"] = season
	rows = frappe.get_list("Leaf Analysis", filters=f, fields=["name", "block", "section", "sampling_date", "laboratory", "docstatus"],
		order_by="sampling_date desc", limit_page_length=6)
	_block_context(rows)
	return rows


def _fertigation(farm):
	"""Active fertigation programmes with how much of production grows under each."""
	if not frappe.has_permission("Fertigation Programme", "read"):
		return []
	rows = [r for r in frappe.get_list("Fertigation Programme", filters={"is_active": 1}, fields=["name", "title", "section", "variety", "farm"],
		order_by="section asc, variety asc", limit_page_length=0) if not farm or not r.farm or r.farm == farm][:12]
	_with_production("Fertigation Programme", rows)
	return rows


def _production_panel(farm):
	"""Production behind the season: the blocks crop nutrition plans for, their area and plants, the stages their
	crops are in, the varieties, and the casual labour on them lately."""
	names = _cnp_block_names(farm)
	ctx = production.context(names)
	stages, varieties = {}, {}
	area = plants = labour = 0
	for c in ctx.values():
		area += flt(c.get("area_ha"))
		plants += cint(c.get("plant_count"))
		labour += cint((c.get("labour") or {}).get("person_days"))
		if c.get("current_stage"):
			stages[c["current_stage"]] = stages.get(c["current_stage"], 0) + 1
		if c.get("variety"):
			varieties[c["variety"]] = varieties.get(c["variety"], 0) + 1
	return {"blocks": len(ctx), "area_ha": round(area, 2), "plants": plants, "labour_person_days": labour,
		"labour_days": next(((c.get("labour") or {}).get("days") for c in ctx.values()), 30), "in_cycle": sum(1 for c in ctx.values() if c.get("cycle")),
		"stages": sorted(({"stage": k, "blocks": v} for k, v in stages.items()), key=lambda r: -r["blocks"]),
		"varieties": sorted(({"variety": k, "blocks": v} for k, v in varieties.items()), key=lambda r: -r["blocks"])[:10]}


def _attendance_today(farm):
	filters = {"date": frappe.utils.today()}
	if farm:
		filters["farm"] = farm
	if not frappe.has_permission("Casual Labour Attendance", "read"):
		return None
	out = {}
	for status in frappe.get_list("Casual Labour Attendance", filters=filters, pluck="status", limit_page_length=0):
		out[status] = out.get(status, 0) + 1
	return out


# -- labour: what the plans need, and Work Management's plan and actuals for it (upandecnp.upandecnp.labour) ------


@frappe.whitelist(methods=["POST"])
@run
def get_labour(farm=None, from_date=None, to_date=None):
	"""Planned against actual labour over a window (default: this week and the settings' horizon): totals, by
	activity, by week, and each need with its Work Management planner, state, cost and note."""
	from upandecnp.upandecnp import labour

	return labour.summary(farm or None, from_date or None, to_date or None)


@frappe.whitelist(methods=["POST"])
@run
def send_labour(farm=None, from_date=None, to_date=None):
	"""The "Send labour to Work Management" button: re-sync the window now, then return the fresh summary."""
	from upandecnp.upandecnp import labour

	result = labour.send_to_work_management(farm or None, from_date or None, to_date or None)
	return dict(labour.summary(farm or None, from_date or None, to_date or None), result=result)
