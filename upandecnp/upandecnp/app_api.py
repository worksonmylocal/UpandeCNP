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
