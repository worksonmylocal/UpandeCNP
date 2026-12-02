"""What crop nutrition tells production, through the hooks production reads (see docs/production-contract.md).

	production_unit_activity -> unit_activity(unit, limit): the applications, leaf analyses and block plans on a
	block (or on the blocks of a section), shown on the block in production's app and opening here.

Everything is read with frappe.get_list, so a user sees on production's block exactly the crop nutrition records
the desk would show them (the farm-role scoping included).
"""

from urllib.parse import quote

import frappe
from frappe.utils import cint, flt

from upandecnp.upandecnp import production
from upandecnp.upandecnp.utils.season import round_start

SOURCE = "Crop Nutrition"
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
	"November", "December"]


def _url(view, doctype, name):
	return f"/nutrition_app#/{view}?open={quote(doctype)}/{quote(name)}"


def _kg(v):
	return f"{round(flt(v)):,} kg"


def unit_activity(unit, limit=20):
	"""[{date, title, detail, source, url}] for a production unit, newest first."""
	if not unit:
		return []
	blocks = [unit] if production.is_block(unit) else production.block_names(section=unit)
	if not blocks:
		return []
	limit = cint(limit) or 20
	out = []
	if frappe.has_permission("Fertilizer Application", "read"):
		for r in frappe.get_list("Fertilizer Application", filters={"block": ("in", blocks), "docstatus": 1},
				fields=["name", "application_date", "block", "fertilizer_product_name", "fertilizer_product",
					"actual_quantity_applied_kg", "applied_in_full", "supervisor_name"],
				order_by="application_date desc", limit_page_length=limit):
			detail = _kg(r.actual_quantity_applied_kg) + ("" if r.applied_in_full else " (part)")
			if len(blocks) > 1:
				detail += f" on {r.block}"
			if r.supervisor_name:
				detail += f" · {r.supervisor_name}"
			out.append({"date": str(r.application_date), "title": f"Fertiliser applied: {r.fertilizer_product_name or r.fertilizer_product}",
				"detail": detail, "source": SOURCE, "url": _url("applications", "Fertilizer Application", r.name)})
	if frappe.has_permission("Leaf Analysis", "read"):
		for r in frappe.get_list("Leaf Analysis", filters={"block": ("in", blocks), "docstatus": ("<", 2)},
				fields=["name", "sampling_date", "block", "laboratory", "season"], order_by="sampling_date desc",
				limit_page_length=5):
			if not r.sampling_date:
				continue
			out.append({"date": str(r.sampling_date), "title": "Leaf analysis sampled",
				"detail": " · ".join(x for x in (r.season, r.laboratory, r.block if len(blocks) > 1 else None) if x),
				"source": SOURCE, "url": _url("leaf", "Leaf Analysis", r.name)})
	if frappe.has_permission("Block Fertilizer Plan", "read"):
		# what is still to go: dated on the first of its month (in its season's year), so it sorts among the rest
		for r in frappe.get_list("Block Fertilizer Plan",
				filters={"block": ("in", blocks), "docstatus": 1, "status": ("in", ["Planned", "Issued"])},
				fields=["name", "block", "application_month", "application_year", "season", "fertilizer_product_name",
					"fertilizer_product", "total_kg_required", "status"], limit_page_length=limit):
			if r.application_month not in MONTHS:
				continue
			when = str(round_start(r.application_month, r.application_year, r.season))
			out.append({"date": when, "title": f"Fertiliser due: {r.fertilizer_product_name or r.fertilizer_product}",
				"detail": f"{_kg(r.total_kg_required)} · {r.status}" + (f" on {r.block}" if len(blocks) > 1 else ""),
				"source": SOURCE, "url": _url("plans", "Block Fertilizer Plan", r.name)})
	out.sort(key=lambda r: r["date"], reverse=True)
	return out[:limit]
