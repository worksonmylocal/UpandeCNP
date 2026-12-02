"""Where Crop Nutrition reads Production's master data.

UpandeCNP plugs into upande_production (required_apps): it keeps no farms, sections or blocks of its own.
  farm     -> Farm (its nutrition settings: a row of Crop Nutrition Planning Settings.farms)
  section  -> Production Unit that is a group (a phase / section of blocks)
  block    -> Production Unit that is not a group
  crop     -> Nutrition Profile of the block's Production Section (optionally its Field Crop)
Trees, planting year, variety and last year's yield come from the block's open Production Crop Cycle and
its Production Harvests. Every reader of CNP's old Farm Block fields goes through block(), which returns
them under their old names (block_name, tree_count, previous_year_yield_kg_ha, ...).
"""

import frappe
from frappe.utils import flt, getdate, add_years, nowdate

UNIT = "Production Unit"
SETTINGS = "Crop Nutrition Planning Settings"


# -- farms -----------------------------------------------------------------------------------------

def _farm_rows():
	cache = frappe.flags.setdefault("cnp_farm_rows", {})
	if not cache:
		for r in frappe.get_all("Crop Nutrition Farm", filters={"parenttype": SETTINGS},
				fields=["farm", "is_active", "farm_manager", "warehouse", "default_profile", "external_farm_code"]):
			cache[r.farm] = r
	return cache


def farm_settings(farm):
	"""{farm, is_active, farm_manager, warehouse, default_profile, external_farm_code} or an empty dict."""
	return _farm_rows().get(farm) or frappe._dict()


def farm_warehouse(farm):
	return farm_settings(farm).get("warehouse") if farm else None


def farm_manager(farm):
	return farm_settings(farm).get("farm_manager") if farm else None


def active_farms():
	"""The farms that plan crop nutrition: [{name, farm_manager, warehouse}]."""
	return [frappe._dict(name=f, farm_manager=r.farm_manager, warehouse=r.warehouse)
		for f, r in sorted(_farm_rows().items()) if r.is_active]


def farm_exists(farm):
	return bool(farm) and frappe.db.exists("Farm", farm)


# -- sections and blocks ---------------------------------------------------------------------------

def is_block(name):
	return bool(name) and frappe.db.get_value(UNIT, name, "is_group") == 0


def farm_of(unit):
	return frappe.db.get_value(UNIT, unit, "farm") if unit else None


def section_of(block):
	return frappe.db.get_value(UNIT, block, "parent_production_unit") if block else None


def sections(farm=None):
	"""Group units (sections) with at least one block: [{name, section_name, farm, company, is_active}]."""
	filters = {"is_group": 1, "status": ("!=", "Retired")}
	if farm:
		filters["farm"] = farm
	rows = frappe.get_all(UNIT, filters=filters, fields=["name", "unit_name as section_name", "farm", "company", "status"],
		order_by="unit_name asc")
	return [frappe._dict(r, is_active=1 if r.status != "Retired" else 0) for r in rows]


def section(name):
	r = frappe.db.get_value(UNIT, name, ["name", "unit_name as section_name", "farm", "company", "status"], as_dict=True)
	return frappe._dict(r, is_active=1 if r.status != "Retired" else 0) if r else None


def profile_for(crop, field_crop=None):
	"""The Nutrition Profile of a Production Section (its Field Crop's first, when it has one)."""
	if not crop:
		return None
	if field_crop:
		name = frappe.db.get_value("Nutrition Profile", {"section": crop, "field_crop": field_crop})
		if name:
			return name
	return frappe.db.get_value("Nutrition Profile", {"section": crop, "field_crop": ("is", "not set")}) \
		or frappe.db.get_value("Nutrition Profile", {"section": crop})


def _cycle(unit):
	return frappe.db.get_value("Production Crop Cycle", {"unit": unit, "status": ("not in", ["Closed", "Cancelled"])},
		["name", "variety", "field_crop", "plant_count", "planting_date", "start_date", "last_season_yield_kg"],
		as_dict=True, order_by="start_date desc")


def _last_year_kg(unit):
	end = getdate(nowdate())
	start = add_years(end, -1)
	return flt(frappe.db.sql("""select sum(qty) from `tabProduction Harvest`
		where unit = %s and harvest_date between %s and %s""", (unit, start, end))[0][0])


def block(name):
	"""A block in CNP's old Farm Block shape, or None."""
	u = frappe.db.get_value(UNIT, name, ["name", "unit_name", "avocado_block_code", "parent_production_unit", "farm", "company",
		"crop", "area_ha", "plant_count", "cost_center", "is_group"], as_dict=True)
	if not u or u.is_group:
		return None
	c = _cycle(name) or frappe._dict()
	planted = c.planting_date or c.start_date
	area = flt(u.area_ha)
	kg = flt(c.last_season_yield_kg) or _last_year_kg(name)
	return frappe._dict(
		name=u.name, block_name=u.unit_name, block_number=u.avocado_block_code or u.unit_name,
		section=u.parent_production_unit, farm=u.farm, company=u.company,
		production_section=u.crop, crop=profile_for(u.crop, c.field_crop),
		area_ha=area, tree_count=u.plant_count or c.plant_count or 0, cost_center=u.cost_center,
		planting_year=getdate(planted).year if planted else None,
		variety=c.variety, previous_year_yield_kg_ha=round(kg / area, 1) if area and kg else 0,
	)


def block_names(farm=None, section=None, names=None):
	filters = {"is_group": 0, "status": ("!=", "Retired")}
	if farm:
		filters["farm"] = farm
	if section:
		filters["parent_production_unit"] = section
	if names is not None:
		filters["name"] = ("in", list(names) or [""])
	return frappe.get_all(UNIT, filters=filters, pluck="name", order_by="unit_name asc")


def blocks(farm=None, section=None, names=None):
	"""Blocks in the old Farm Block shape, by farm, section and/or names."""
	return [b for b in (block(n) for n in block_names(farm, section, names)) if b]


def context(names):
	"""Where each block stands today, from production's contract (upande_production.production.logic.plugins):
	{block: {unit_name, farm, section, section_name, variety, area_ha, plant_count, current_stage, cycle_week,
	days_to_harvest, labour: {entries, workers, person_days, days}}}. {} on a production without it."""
	try:
		from upande_production.production.logic.plugins import units_context
	except ImportError:
		return {}
	return units_context(names)


# -- attendance: production's Casual Labour Attendance -----------------------------------------------
# CNP's applicator register writes production's attendance (one row per employee per day). CNP checks the
# supervisor owns the applicator before calling; the row then records the supervisor's user as marked_by
# and the block the applicator was on that day in the note.

ATT = "Casual Labour Attendance"


def mark_attendance(employee, day, status, block=None):
	day = getdate(day)
	name = frappe.db.get_value(ATT, {"employee": employee, "date": day})
	doc = frappe.get_doc(ATT, name) if name else frappe.new_doc(ATT)
	if not name:
		doc.employee, doc.date = employee, day
	doc.status = status
	doc.farm = farm_of(block) if block else doc.farm
	if block:
		doc.note = f"Block {frappe.db.get_value(UNIT, block, 'unit_name') or block}"
	doc.save(ignore_permissions=True)
	return doc


def attendance_status(employees, day):
	"""{employee: status} for the day."""
	if not employees:
		return {}
	return {r.employee: r.status for r in frappe.get_all(ATT, filters={"employee": ("in", list(employees)), "date": getdate(day)},
		fields=["employee", "status"])}


def attendance_marked_by(day, supervisors):
	"""{supervisor employee: rows they marked that day} (marked_by holds the supervisor's user)."""
	if not supervisors:
		return {}
	users = dict(frappe.get_all("Employee", filters={"name": ("in", list(supervisors)), "user_id": ("is", "set")},
		fields=["user_id", "name"], as_list=True))
	if not users:
		return {}
	rows = frappe.db.sql(f"select marked_by, count(*) from `tab{ATT}` where date = %s and marked_by in %s group by marked_by",
		(getdate(day), tuple(users)))
	return {users[u]: n for u, n in rows}
