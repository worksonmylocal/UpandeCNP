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


def run(fn):
	"""Envelope: the function's dict, or {"error": msg} with the transaction rolled back."""
	@functools.wraps(fn)
	def wrapper(*args, **kwargs):
		try:
			out = fn(*args, **kwargs)
			return out if isinstance(out, dict) else {"data": out}
		except frappe.PermissionError as e:
			frappe.db.rollback()
			return {"error": str(e) or _("You do not have permission to do that.")}
		except frappe.ValidationError as e:
			frappe.db.rollback()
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

SETTING_FIELDS = ("upcoming_alert_days", "variance_threshold_pct", "require_programme_approval", "scope_farm")


@frappe.whitelist(methods=["POST"])
@run
def get_settings():
	doc = frappe.get_single(SETTINGS)
	return {
		**{f: doc.get(f) for f in SETTING_FIELDS},
		"farms": [{k: r.get(k) for k in ("farm", "is_active", "farm_manager", "warehouse", "default_profile", "external_farm_code")}
			for r in doc.get("farms") or []],
		"programme_approvers": [{"approver": r.approver, "title": r.title} for r in doc.get("programme_approvers") or []],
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
			doc.set(f, cint(v) if f in ("upcoming_alert_days", "require_programme_approval") else
				(flt(v) if f == "variance_threshold_pct" else (v or None)))
	if "farms" in data:
		doc.set("farms", [{k: r.get(k) for k in ("farm", "is_active", "farm_manager", "warehouse", "default_profile", "external_farm_code")}
			for r in data["farms"] or [] if r.get("farm")])
	if "programme_approvers" in data:
		doc.set("programme_approvers", [{"approver": r.get("approver"), "title": r.get("title")}
			for r in data["programme_approvers"] or [] if r.get("approver")])
	doc.save()
	return get_settings.__wrapped__()


# -- lists: one page per record type, every record opening in the app's modal ------------------------------
# doctype -> (fields listed, fields searched, farm field, order). frappe.get_list applies the same permission
# rules as the desk (the farm-role scoping included), so a page shows exactly what the desk list would.
LISTS = {
	"Fertilizer Programme": (["name", "farm", "season", "scope_type", "programme_type", "crop", "docstatus", "modified"], ["name", "season"], "farm", "modified desc"),
	"Block Fertilizer Plan": (["name", "block", "section", "season", "application_month", "fertilizer_product_name", "total_kg_required", "status", "progress", "fertilizer_programme"], ["name", "block", "fertilizer_product_name", "fertilizer_programme"], "farm", "modified desc"),
	"Fertilizer Application": (["name", "application_date", "block", "fertilizer_product_name", "planned_quantity_kg", "actual_quantity_applied_kg", "variance_kg", "supervisor_name", "docstatus"], ["name", "block", "fertilizer_product_name", "supervisor_name"], "farm", "application_date desc"),
	"Fertilizer Store Request": (["name", "request_date", "block", "fertilizer_product_name", "quantity_requested_kg", "status", "docstatus"], ["name", "block", "fertilizer_product_name"], "farm", "modified desc"),
	"Correction Request": (["name", "requested_on", "request_type", "block", "fertilizer_product_name", "original_quantity", "corrected_quantity", "requester_name", "status"], ["name", "block", "requester_name"], "farm", "modified desc"),
	"Fertilizer Budget": (["name", "season", "fertilizer_programme", "total_budget_ksh", "total_actual", "total_variance_ksh", "docstatus"], ["name", "season", "fertilizer_programme"], "farm", "modified desc"),
	"Leaf Analysis": (["name", "block", "section", "season", "sampling_date", "laboratory", "docstatus"], ["name", "block", "season", "laboratory"], "farm", "sampling_date desc"),
	"Nutrition Calendar": (["name", "farm", "season", "modified"], ["name", "season"], "farm", "modified desc"),
	"Nutrition Profile": (["name", "crop_name", "section", "field_crop", "item"], ["name", "crop_name", "section"], None, "crop_name asc"),
	"Leaf Analysis Norm": (["name", "crop", "nutrient", "low", "high", "midpoint", "unit"], ["crop", "nutrient"], None, "crop asc, nutrient asc"),
	"Fertilizer Product": (["name", "product_name", "product_code", "nutrient", "item_group", "disabled"], ["name", "product_name", "product_code"], None, "product_name asc"),
}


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
	or_filters = {f: ("like", f"%{search}%") for f in searched if f == "name" or meta.has_field(f)} if search else None
	rows = frappe.get_list(doctype, filters=filters, or_filters=or_filters, fields=fields, order_by=order,
		start=cint(start), page_length=min(cint(limit) or 50, 500))
	total = len(frappe.get_list(doctype, filters=filters, or_filters=or_filters, pluck="name", limit_page_length=0)) if search or filters else frappe.db.count(doctype)
	return {"rows": rows, "total": total, "can_create": bool(frappe.has_permission(doctype, "create")),
		"submittable": bool(meta.is_submittable)}


@frappe.whitelist(methods=["POST"])
@run
def list_blocks(farm=None):
	"""Production's blocks as crop nutrition sees them: area, trees, variety, planting year and last year's
	yield, from Production Unit and its crop cycle (read-only here: blocks are kept in production)."""
	frappe.has_permission("Production Unit", "read", throw=True)
	return {"rows": production.blocks(farm=farm)}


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
