"""Demo data for the Crop Nutrition app, made from the site's own production records.

    bench --site <site> execute upandecnp.upandecnp.demo_seed.seed [--kwargs "{'farm': '<Farm>'}"]
    bench --site <site> execute upandecnp.upandecnp.demo_seed.clear
    bench --site <site> execute upandecnp.upandecnp.demo_seed.summary

Nothing here names a client, farm, person or approver. Everything is read from production:
  farms       the Farms holding blocks of a Production Section that uses crop nutrition
  sections    the group Production Units (phases / sections) of those Production Sections
  blocks      their non-group Production Units (area, trees and yield through production.block())
  varieties   the varieties on the blocks' open Production Crop Cycles (calendar events, fertigation)
  people      Production Supervisors (by Production Supervisor Assignment first) and their Casual Labourers
  products    the site's own fertiliser Items, matched by name to the usual nutrient sources
  store       the farm's fertiliser store (CNP settings, then Farm.custom_fertilizer_store, then the warehouse
              that holds the most fertiliser for the farm's company)
The agronomy (nutrient rates per tonne, leaf norms, monthly splits) is textbook tree-crop data, not anyone's.

The data goes through the same code the app uses: a programme is started, pulled, loaded, its Items chosen,
calculated, signed and submitted through app_api; store requests are raised with the field API's
create_store_request and issued against the Material Request; applications are Fertilizer Application
documents (they issue their own stock); corrections go through utils.corrections. The season runs from March
to February, so by today some months are done, some behind and some still to come.

Every record made is remembered in one global default (REGISTRY) - the roots by name, everything downstream
through its link to a seeded programme - and clear() removes exactly that, nothing the site already had.
Running seed() again while the registry holds data does nothing (clear() first, or seed(reset=1)).
"""

import calendar as pycal
import json
import random
import re

import frappe
from frappe.utils import add_days, cint, flt, getdate, today

from upandecnp.upandecnp import api as field
from upandecnp.upandecnp import app_api
from upandecnp.upandecnp import production

MARK = "CNP demo"
REGISTRY = "upandecnp_demo_seed"
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
	"November", "December"]
SEASON_START = 3  # March: a season runs March to February (and is named "<year>/<year+1>")

# The usual nutrient sources, matched against the site's Items by name (first source found per key wins).
# key, nutrient, product code, product name, item-name pattern, nutrient %, bag kg, kg nutrient per tonne fruit,
# compost netting, source group
SOURCES = [
	("N", "N", "CAN", "Calcium ammonium nitrate (CAN)", r"\bCAN\b|calcium ammonium nitrate", 26, 50, 7.5, 1, None),
	("N", "N", "UREA", "Urea", r"^urea$|\burea 46", 46, 50, 7.5, 1, None),
	("P", "P", "MAP", "Mono-ammonium phosphate (MAP)", r"\bMAP\b|mono.?ammonium phosphate", 22, 50, 2.5, 0, None),
	("P", "P", "TSP", "Triple superphosphate (TSP)", r"\bTSP\b|triple super", 20, 50, 2.5, 0, None),
	("P", "P", "DAP", "Di-ammonium phosphate (DAP)", r"\bDAP\b|di.?ammonium phosphate", 20, 50, 2.5, 0, None),
	("MOP", "K", "MOP", "Muriate of potash (MOP)", r"\bMOP\b|muriate", 50, 50, 10.2, 0, "K"),
	("SOP", "K", "SOP", "Sulphate of potash (SOP)", r"potass?ium sulphate|\bSOP\b|K2SO4", 42, 50, 10.2, 0, "K"),
	("Ca", "Ca", "CALNIT", "Calcium nitrate", r"calcium nitrate", 19, 25, 4, 0, None),
	("Mg", "Mg", "MAGNIT", "Magnesium nitrate", r"magnesium nitrate", 9.5, 25, 1.5, 0, None),
	("Mg", "Mg", "MAGSUL", "Magnesium sulphate", r"magnesium sulphate|epsom", 9.9, 25, 1.5, 0, None),
	("B", "B", "BORON", "Boron (Solubor)", r"solubor|borax|\bboron\b", 20.5, 25, 0.05, 0, None),
]

# How each nutrient's year is split over the season's months (K by product, on the Potassium Schedule).
SPLIT = {
	"N": [("March", 35), ("June", 25), ("October", 25), ("January", 15)],
	"P": [("March", 100)],
	"Ca": [("May", 50), ("September", 50)],
	"Mg": [("July", 50), ("December", 50)],
	"B": [("September", 100)],
}
K_SPLIT = {
	("MOP", "SOP"): [("MOP", "April", 35), ("SOP", "August", 30), ("MOP", "November", 20), ("SOP", "January", 15)],
	("MOP",): [("MOP", "April", 40), ("MOP", "August", 30), ("MOP", "November", 30)],
	("SOP",): [("SOP", "April", 40), ("SOP", "August", 30), ("SOP", "November", 30)],
}

# Leaf norms for an evergreen fruit tree (dry-matter basis): nutrient, low, high, unit, chance of a deficient block
NORMS = [
	("N", 2.0, 2.6, "%", 0.2), ("P", 0.08, 0.25, "%", 0.08), ("K", 0.75, 2.0, "%", 0.3), ("Ca", 1.0, 3.0, "%", 0.1),
	("Mg", 0.25, 0.8, "%", 0.15), ("S", 0.2, 0.6, "%", 0.05), ("Zn", 30, 150, "ppm", 0.35), ("B", 40, 100, "ppm", 0.25),
	("Mn", 30, 500, "ppm", 0.05),
]
TIERS = [("15T", None, 15000, 15), ("18T", 15000, 18000, 18), ("20T", 18000, 20000, 20), ("24T", 20000, None, 24)]

PARTIAL_REASONS = ["Rain stopped the round before the block was finished.", "Spreader broke down half way.",
	"The store was short on the day; the balance follows.", "Part of the block was waterlogged."]


# -- the registry ---------------------------------------------------------------------------------------

def _reg():
	rows = frappe.db.sql("""select defkey, defvalue from tabDefaultValue where parent='__default'
		and (defkey=%s or defkey like %s)""", (REGISTRY, REGISTRY + "#%"), as_dict=True)
	chunks = sorted(rows, key=lambda r: cint(r.defkey.partition("#")[2]))
	return json.loads("".join(r.defvalue or "" for r in chunks) or "{}")


def _save_reg(reg):
	"""In 60k pieces: a DefaultValue holds a TEXT column, and the registry can outgrow one."""
	frappe.db.sql("delete from tabDefaultValue where parent='__default' and (defkey=%s or defkey like %s)",
		(REGISTRY, REGISTRY + "#%"))
	text = json.dumps(reg) if reg else ""
	for i in range(0, len(text), 60000):
		frappe.get_doc({"doctype": "DefaultValue", "parent": "__default", "parenttype": "__default",
			"parentfield": "system_defaults", "defkey": f"{REGISTRY}#{i // 60000}", "defvalue": text[i:i + 60000]}).db_insert()


def _track(reg, doctype, name):
	if name not in reg.setdefault(doctype, []):
		reg[doctype].append(name)


def _ok(r):
	if isinstance(r, dict) and r.get("error"):
		frappe.throw(r["error"])
	return r


# -- what production says ----------------------------------------------------------------------------------

def _season(day):
	y = day.year if day.month >= SEASON_START else day.year - 1
	return y, f"{y}/{y + 1}"


def _month_start(month, start_year):
	idx = MONTHS.index(month) + 1
	return getdate(f"{start_year if idx >= SEASON_START else start_year + 1}-{idx:02d}-01")


def _month_end(d):
	return getdate(f"{d.year}-{d.month:02d}-{pycal.monthrange(d.year, d.month)[1]:02d}")


def _crop_sections():
	if not frappe.db.has_column("Production Section", "uses_crop_nutrition"):
		return []
	return frappe.get_all("Production Section", filters={"uses_crop_nutrition": 1, "enabled": 1}, pluck="name")


def _farm_sections(farm, crops):
	"""Group units of the crop-nutrition Production Sections on the farm that hold blocks with area."""
	out = []
	for s in frappe.get_all("Production Unit", filters={"farm": farm, "is_group": 1, "crop": ("in", crops),
			"status": ("!=", "Retired")}, fields=["name", "crop"], order_by="unit_name asc"):
		area = flt(frappe.db.sql("""select sum(area_ha) from `tabProduction Unit` where parent_production_unit=%s
			and is_group=0 and status!='Retired'""", s.name)[0][0])
		if area > 0:
			out.append(s)
	return out


def _farms(farm, crops):
	if farm:
		return [farm]
	names = frappe.db.sql("""select distinct farm from `tabProduction Unit` where is_group=0 and status!='Retired'
		and crop in %s and farm is not null""", (tuple(crops),), pluck=True)
	return sorted(f for f in names if not f.startswith("_Test"))


def _warehouse(farm, company):
	wh = production.farm_warehouse(farm)
	if not wh and frappe.db.has_column("Farm", "custom_fertilizer_store"):
		wh = frappe.db.get_value("Farm", farm, "custom_fertilizer_store")
	if not wh:
		row = frappe.db.sql("""select b.warehouse from tabBin b join tabItem i on i.name=b.item_code
			join tabWarehouse w on w.name=b.warehouse
			where i.item_group like %s and w.company=%s and w.is_group=0 group by b.warehouse
			order by sum(b.actual_qty) desc limit 1""", ("%ertili%", company))
		wh = row[0][0] if row else None
	return wh or frappe.db.get_single_value("Stock Settings", "default_warehouse")


def _items_by_source():
	"""{key: (source row, item)} for the nutrient sources the site stocks, first match per key."""
	items = frappe.db.sql("""select i.name, i.item_name, i.item_group, i.valuation_rate, i.stock_uom from tabItem i
		where i.disabled=0 and i.is_stock_item=1 and (i.item_group like %s or i.item_group like %s)
		order by i.item_name""", ("%ertili%", "%oliar%"), as_dict=True)
	found = {}
	for src in SOURCES:
		key, pattern = src[0], src[4]
		if key in found:
			continue
		for it in items:
			if (it.stock_uom or "").lower() in ("kg", "kgs", "kilogram") and re.search(pattern, it.item_name or "", re.I):
				found[key] = (src, it)
				break
	return found


def _cycles(units):
	if not units:
		return []
	return frappe.get_all("Production Crop Cycle", filters={"unit": ("in", units), "status": ("not in", ["Closed", "Cancelled"])},
		fields=["unit", "variety", "field_crop", "plant_count", "status"])


def _people(farm, crop, blocks):
	"""Supervisors (Employee, user) for the blocks, and each one's field team."""
	assigned = frappe.get_all("Production Supervisor Assignment", filters={"farm": farm, "crop": crop},
		fields=["unit", "supervisor"], order_by="week_start desc") if frappe.db.exists("DocType", "Production Supervisor Assignment") else []
	sups = list(dict.fromkeys(a.supervisor for a in assigned if a.supervisor))
	if not sups and frappe.db.exists("DocType", "Production Supervisor"):
		sups = frappe.get_all("Production Supervisor", filters={"active": 1, "farm": ("in", [farm, "", None])}, pluck="employee")
	if not sups:
		sups = frappe.get_all("Employee", filters={"status": "Active", "designation": ("like", "%upervisor%")}, pluck="name")
	sups = [s for s in sups if frappe.db.get_value("Employee", s, "status") == "Active"]
	if not sups:
		frappe.throw(f"No production supervisor found for {farm} / {crop}: one is needed to record applications.")

	users = {}
	for s in sups:
		users[s] = (frappe.db.get_value("Production Supervisor", s, "user") if frappe.db.exists("Production Supervisor", s) else None) \
			or frappe.db.get_value("Employee", s, "user_id")

	teams = {s: [] for s in sups}
	if frappe.db.exists("DocType", "Casual Labourer"):
		labourers = frappe.get_all("Casual Labourer", filters={"active": 1}, fields=["employee", "supervisor"], order_by="employee asc")
		pool = []
		for lab in labourers:
			if frappe.db.get_value("Employee", lab.employee, "status") != "Active":
				continue
			(teams[lab.supervisor] if lab.supervisor in teams else pool).append(lab.employee)
		for i, emp in enumerate(pool):
			teams[sups[i % len(sups)]].append(emp)

	by_block = {a.unit: a.supervisor for a in assigned if a.unit in blocks and a.supervisor in teams}
	block_sup = {b: by_block.get(b) or sups[i % len(sups)] for i, b in enumerate(blocks)}
	return sups, users, teams, block_sup


# -- master data ----------------------------------------------------------------------------------------

def _products(reg, found):
	"""Fertilizer Product per source the site stocks: {key: product code}."""
	out = {}
	for key, (src, item) in found.items():
		code = src[2]
		existing = frappe.db.get_value("Fertilizer Product", {"search_terms": ("like", f"%{item.item_name}%")}, "name")
		if existing:
			out[key] = existing
			continue
		if not frappe.db.exists("Fertilizer Product", code):
			frappe.get_doc({"doctype": "Fertilizer Product", "product_code": code, "product_name": src[3], "nutrient": src[1],
				"item_group": item.item_group, "search_terms": item.item_name}).insert(ignore_permissions=True)
			_track(reg, "Fertilizer Product", code)
		out[key] = code
	return out


def _profile(reg, crop, field_crop, found, products):
	"""The Production Section's Nutrition Profile (an existing one is used as it is)."""
	existing = production.profile_for(crop, field_crop)
	if existing:
		return existing
	name = field_crop or crop
	if frappe.db.exists("Nutrition Profile", name):
		name = f"{name} ({crop})"
	keys = [k for k in ("N", "P", "MOP", "SOP", "Ca", "Mg", "B") if k in found]
	doc = frappe.get_doc({"doctype": "Nutrition Profile", "crop_name": name, "section": crop, "field_crop": field_crop,
		"compost_dose_kg": 25, "compost_n_pct": 2.5, "leaf_adjustment_pct": 10,
		"yield_tiers": [{"tier_label": t, "min_yield_kg_ha": lo, "max_yield_kg_ha": hi, "tier_tonnage": ton, "sort_order": i}
			for i, (t, lo, hi, ton) in enumerate(TIERS, 1)],
		"nutrient_rules": [{"fertilizer_product": found[k][1].name, "product": products[k], "nutrient": found[k][0][1],
			"rate_per_tonne": found[k][0][7], "bag_weight_kg": found[k][0][6], "product_nutrient_pct": found[k][0][5],
			"apply_compost_netting": found[k][0][8], "nutrient_source_group": found[k][0][9]} for k in keys]})
	doc.insert(ignore_permissions=True)
	_track(reg, "Nutrition Profile", doc.name)
	for nutrient, low, high, unit, _p in NORMS:
		if not frappe.db.exists("Leaf Analysis Norm", {"crop": doc.name, "nutrient": nutrient}):
			n = frappe.get_doc({"doctype": "Leaf Analysis Norm", "crop": doc.name, "nutrient": nutrient, "low": low,
				"high": high, "unit": unit}).insert(ignore_permissions=True)
			_track(reg, "Leaf Analysis Norm", n.name)
	return doc.name


def _settings_row(reg, farm, warehouse, profile):
	s = frappe.get_single("Crop Nutrition Planning Settings")
	if not any(r.farm == farm for r in s.get("farms") or []):
		s.append("farms", {"farm": farm, "is_active": 1, "warehouse": warehouse, "default_profile": profile})
		s.save(ignore_permissions=True)
		_track(reg, "settings_farms", farm)
	# the demo's seasons start in SEASON_START: say so, so its rounds are due in the right year
	if frappe.get_meta("Crop Nutrition Planning Settings").has_field("season_start_month"):
		frappe.db.set_single_value("Crop Nutrition Planning Settings", "season_start_month", MONTHS[SEASON_START - 1])
	frappe.flags.pop("cnp_farm_rows", None)


def _events(varieties, start_year):
	"""Calendar events from the varieties' own flowering seasons and flowering-to-harvest weeks."""
	rows = []
	for v in varieties:
		vd = frappe.get_cached_doc("Production Variety", v)
		for fs in vd.get("flowering_seasons") or []:
			if not fs.start_month:
				continue
			start = MONTHS.index(fs.start_month)
			to_harvest = cint(fs.weeks_flowering_to_harvest or vd.get("weeks_flowering_to_harvest")) or 40
			window = cint(vd.get("harvest_window_weeks")) or 12
			h0 = (start + round(to_harvest / 4.35)) % 12
			h1 = (h0 + max(round(window / 4.35) - 1, 0)) % 12
			tag = f"{v} - {fs.season_name or 'flowering'}"
			rows += [
				{"event_type": "Flowering", "start_month": MONTHS[start], "end_month": MONTHS[(start + 1) % 12],
					"description": tag, "fertilizer_interaction_notes": "Boron and calcium before and through flowering."},
				{"event_type": "Fruit Development", "start_month": MONTHS[(start + 2) % 12], "end_month": MONTHS[(h0 - 1) % 12],
					"description": tag, "fertilizer_interaction_notes": "Potassium carries fruit size; keep N moderate."},
				{"event_type": "Harvest", "start_month": MONTHS[h0], "end_month": MONTHS[h1], "description": tag},
				{"event_type": "Flush", "start_month": MONTHS[(h1 + 1) % 12], "end_month": MONTHS[(h1 + 2) % 12],
					"description": tag, "fertilizer_interaction_notes": "Nitrogen feeds the post-harvest flush."},
			]
	rows.append({"event_type": "Leaf Sampling", "start_month": MONTHS[SEASON_START - 2], "end_month": MONTHS[SEASON_START - 2],
		"description": "Mature leaves from the last flush, before the season's programme is set."})
	return rows


def _calendar(reg, farm, season, start_year, keys, varieties, products_item):
	name = f"PC-{farm}-{season}"
	if frappe.db.exists("Nutrition Calendar", name):
		return name
	ks = tuple(k for k in ("MOP", "SOP") if k in keys)
	doc = frappe.get_doc({"doctype": "Nutrition Calendar", "season": season, "farm": farm,
		"season_notes": f"<p>{MARK}: the season's nutrient split by month, from the crop's flowering and harvest.</p>",
		"calendar_events": _events(varieties, start_year),
		"fertilizer_schedule": [{"nutrient": n, "application_month": m, "percentage": p}
			for n, split in SPLIT.items() if n in keys for m, p in split],
		"potassium_schedule": [{"fertilizer_product": products_item[k], "application_month": m, "percentage": p}
			for k, m, p in K_SPLIT.get(ks, [])]})
	doc.insert(ignore_permissions=True)
	_track(reg, "Nutrition Calendar", doc.name)
	return doc.name


def _leaf(reg, rng, blocks, season, start_year):
	sampled = add_days(getdate(f"{start_year}-{SEASON_START:02d}-01"), -20)
	if sampled > getdate(today()):
		return 0
	made = 0
	for b in blocks:
		if frappe.db.exists("Leaf Analysis", {"block": b, "season": season, "docstatus": ("<", 2)}):
			continue
		results, low = [], []
		for nutrient, lo, hi, unit, p_def in NORMS:
			r = rng.random()
			if r < p_def:
				v = lo * rng.uniform(0.7, 0.97)
				low.append(nutrient)
			elif r > 0.96:
				v = hi * rng.uniform(1.03, 1.2)
			else:
				v = rng.uniform(lo + (hi - lo) * 0.1, hi - (hi - lo) * 0.15)
			results.append({"nutrient": nutrient, "result_value": round(v, 3 if unit == "%" else 0), "unit": unit})
		doc = frappe.get_doc({"doctype": "Leaf Analysis", "block": b, "season": season,
			"sampling_date": add_days(sampled, rng.randint(0, 6)), "laboratory": "Plant analysis laboratory",
			"report_reference": f"{MARK} {b}",
			"overall_assessment": ("<p>Below range: " + ", ".join(low) + ".</p>") if low else "<p>All tested nutrients in range.</p>",
			"nutrient_results": results})
		# Leaf Analysis still fetches block.section / block.crop (the old Farm Block's fields), which a Production
		# Unit does not have: the link check would fail on them. validate() sets section, farm and crop itself.
		doc.flags.ignore_links = True
		doc.insert(ignore_permissions=True)
		doc.submit()
		_track(reg, "Leaf Analysis", doc.name)
		made += 1
	return made


def _section_fertigation(reg, items, skip):
	"""A section-wide fertigation programme (no variety, no farm) for every enabled Production Section that has
	varieties but is not planned by tonnage here (greenhouse and fertigated crops), fed from the site's Items."""
	def pick(*patterns):
		for p in patterns:
			for it in items:
				if re.search(p, it.item_name or "", re.I):
					return it.item_name
		return None
	cn, kn, mkp, mg = pick(r"calcium nitrate"), pick(r"potassium nitrate"), pick(r"\bMKP\b|mono.?potassium"), \
		pick(r"magnesium nitrate|magnesium sulphate")
	micro, boron = pick(r"trace|micro|chelate|EDDHA|zinc"), pick(r"solubor|borax|boron")

	def feed(*parts):
		return ", ".join(f"{name} {rate}" for name, rate in parts if name) or None

	stages = [
		("First cycle", 1, 4, "Establishment", 0.8, 5.8, 25, 10, feed((cn, "0.6 kg"), (mkp, "0.3 kg")), None, None, 0),
		("First cycle", 5, 10, "Vegetative growth", 1.4, 5.8, 35, 15, feed((cn, "0.9 kg"), (kn, "0.6 kg"), (mg, "0.4 kg")), feed((micro, "0.5 L/ha")), None, 0),
		("Later cycles", 1, 8, "Shoot development", 1.6, 5.9, 40, 15, feed((cn, "0.8 kg"), (kn, "0.8 kg"), (mg, "0.4 kg")), feed((boron, "0.5 kg/ha")), None, 0),
		("Later cycles", 9, 12, "Bud to harvest", 1.8, 6.0, 45, 20, feed((kn, "1.0 kg"), (mkp, "0.4 kg"), (cn, "0.6 kg")), None, None, 7),
	]
	made = 0
	for sec in frappe.get_all("Production Section", filters={"enabled": 1, "name": ("not in", list(skip) or [""])}, pluck="name"):
		if not frappe.db.exists("Production Variety", {"crop": sec}):
			continue
		if frappe.db.get_value("Fertigation Programme", {"is_active": 1, "section": sec, "variety": ("is", "not set"), "farm": ("is", "not set")}):
			continue
		doc = frappe.get_doc({"doctype": "Fertigation Programme", "section": sec, "is_active": 1,
			"notes": f"{MARK}: section-wide feeding (kg per 10 m3 of stock solution) by week of the cycle; a variety or farm fed differently gets its own.",
			"rows": [{"cycle": c, "week_from": a, "week_to": b, "stage": st, "ec": ec, "ph": ph, "irrigation_dry": dry,
				"irrigation_wet": wet, "irrigation_unit": "m3 per ha", "base_feeding": base,
				"foliar": fol, "drench_spray": dr, "pre_harvest_interval_days": phi}
				for c, a, b, st, ec, ph, dry, wet, base, fol, dr, phi in stages]})
		doc.insert(ignore_permissions=True)
		_track(reg, "Fertigation Programme", doc.name)
		made += 1
	return made


def _fertigation(reg, crop, farm, varieties, items):
	"""An active fertigation programme per variety on the farm, fed from the site's own Items."""
	def pick(*patterns):
		for p in patterns:
			for it in items:
				if re.search(p, it.item_name or "", re.I):
					return it.item_name
		return None
	cn, kn, mkp, mg, mapp = pick(r"calcium nitrate"), pick(r"potassium nitrate"), pick(r"\bMKP\b|mono.?potassium"), \
		pick(r"magnesium nitrate|magnesium sulphate"), pick(r"\bMAP\b")
	boron, zinc = pick(r"solubor|boron"), pick(r"zinc|ZnMn")

	def feed(*parts):
		return ", ".join(f"{name} {rate}" for name, rate in parts if name) or None

	stages = [
		(1, 8, "Post-harvest flush", 1.0, 6.2, 30, 10, feed((cn, "10 kg/ha"), (mapp, "4 kg/ha")), feed((zinc, "1 L/ha")), None, 0),
		(9, 18, "Flowering and fruit set", 1.1, 6.0, 35, 12, feed((cn, "12 kg/ha"), (mkp, "4 kg/ha")), feed((boron, "1 kg/ha")), None, 0),
		(19, 38, "Fruit development", 1.3, 6.0, 45, 15, feed((kn, "12 kg/ha"), (mg, "5 kg/ha"), (cn, "6 kg/ha")), None, None, 0),
		(39, 52, "Maturity and pre-harvest", 1.1, 6.2, 35, 10, feed((kn, "8 kg/ha"), (mg, "3 kg/ha")), None, None, 14),
	]
	made = 0
	for v in varieties:
		if frappe.db.get_value("Fertigation Programme", {"is_active": 1, "section": crop, "variety": v, "farm": farm}):
			continue
		mm = flt(frappe.db.get_value("Production Variety", v, "irrigation_mm_week"))
		doc = frappe.get_doc({"doctype": "Fertigation Programme", "section": crop, "variety": v, "farm": farm, "is_active": 1,
			"notes": f"{MARK}: drip fertigation by stage, weeks counted from the start of the season.",
			"rows": [{"cycle": "Later cycles", "week_from": a, "week_to": b, "stage": st, "ec": ec, "ph": ph,
				"irrigation_dry": mm * 10 if mm else dry, "irrigation_wet": round(mm * 10 / 3, 1) if mm else wet,
				"irrigation_unit": "m3 per ha", "base_feeding": base, "foliar": fol, "drench_spray": dr,
				"pre_harvest_interval_days": phi} for a, b, st, ec, ph, dry, wet, base, fol, dr, phi in stages]})
		doc.insert(ignore_permissions=True)
		_track(reg, "Fertigation Programme", doc.name)
		made += 1
	return made


# -- the programme, through the app's own builder ----------------------------------------------------------

def _build_programme(reg, farm, season, profile, calendar, section, submit=True):
	name = _ok(app_api.new_programme({"farm": farm, "season": season, "crop": profile, "production_calendar": calendar,
		"scope_type": "Section", "scope_section": section}))["name"]
	_track(reg, "Fertilizer Programme", name)
	_ok(app_api.programme_step(name, "pull_blocks"))
	_ok(app_api.programme_step(name, "load_products"))
	doc = frappe.get_doc("Fertilizer Programme", name)
	rule_items = {r.product: r.fertilizer_product for r in frappe.get_doc("Nutrition Profile", profile).nutrient_rules}
	for row in doc.product_selections:
		options = [o["item_code"] for o in _ok(app_api.product_choices(name, row.product))["options"]]
		item = rule_items.get(row.product) if rule_items.get(row.product) in options else (options[0] if options else rule_items.get(row.product))
		_ok(app_api.programme_step(name, "set_item", product=row.product, item=item))
	_ok(app_api.programme_step(name, "calculate"))
	if not submit:
		return name
	for so in frappe.get_doc("Fertilizer Programme", name).get("signoffs") or []:
		_ok(app_api.programme_step(name, "sign", value=1, approver=so.approver))
	detail = _ok(app_api.get_programme(name))
	guard = 0
	while detail.get("transitions") and detail.get("docstatus") == 0 and guard < 6:
		action = next((t for t in detail["transitions"] if not re.search(r"reject|cancel|return", t, re.I)), None)
		if not action:
			break
		detail = _ok(app_api.programme_step(name, "workflow", action=action))
		guard += 1
	if frappe.db.get_value("Fertilizer Programme", name, "docstatus") == 0:
		_ok(app_api.programme_step(name, "submit"))
	for mr in frappe.get_all("Material Request", filters={"custom_fertilizer_programme": name}, pluck="name"):
		_track(reg, "Material Request", mr)
	return name


# -- the season's work: store, requests, applications --------------------------------------------------------

def _fate(rng, start, now):
	"""What happened to a round by today: applied / issued / approved / requested / behind / planned."""
	end = _month_end(start)
	r = rng.random()
	if start > now:
		return "requested" if (start - now).days < 45 and r < 0.15 else "planned"
	if end < now:
		age = (now - end).days
		applied = 0.95 if age > 60 else (0.85 if age > 20 else 0.6)
		issued = 0.02 if age > 60 else (0.05 if age > 20 else 0.2)
		return "applied" if r < applied else ("issued" if r < applied + issued else "behind")
	if r < 0.15 and now.day > 1:
		return "applied"
	return "issued" if r < 0.45 else ("approved" if r < 0.55 else ("requested" if r < 0.75 else "planned"))


def _factor(rng):
	r = rng.random()
	if r < 0.08:
		return rng.uniform(0.7, 0.9)   # partial
	if r < 0.13:
		return rng.uniform(1.18, 1.3)  # over-applied
	return rng.uniform(0.96, 1.04)


def _receipt(reg, farm, company, warehouse, need, prices):
	"""One delivery into the farm's fertiliser store, enough for the work recorded below."""
	rows = []
	for item, qty in need.items():
		have = flt(frappe.db.get_value("Bin", {"item_code": item, "warehouse": warehouse}, "actual_qty"))
		short = qty - have
		if short > 0:
			rows.append({"item_code": item, "qty": round(short * 1.05 + 50), "t_warehouse": warehouse,
				"basic_rate": prices[item], "uom": frappe.db.get_value("Item", item, "stock_uom")})
	if not rows:
		return None
	se = frappe.get_doc({"doctype": "Stock Entry", "stock_entry_type": "Material Receipt", "purpose": "Material Receipt",
		"company": company, "remarks": f"{MARK}: fertiliser delivered to {farm} for the season's programmes", "items": rows})
	cc = frappe.db.get_value("Farm", farm, "custom_cost_center") if frappe.db.has_column("Farm", "custom_cost_center") else None
	cc = cc or frappe.db.get_value("Company", company, "cost_center")
	for r in se.items:
		r.cost_center = cc
	se.insert(ignore_permissions=True)
	se.submit()
	_track(reg, "Stock Entry", se.name)
	return se.name


def _issue(plan, qty, sup):
	"""The field's store request, approved and issued from the store: (material request, stock entry)."""
	from erpnext.stock.doctype.material_request.material_request import make_stock_entry
	mr_name = field.create_store_request(plan.name, qty, employee=sup)["name"]
	mr = frappe.get_doc("Material Request", mr_name)
	if mr.docstatus == 0:
		mr.flags.ignore_permissions = True
		mr.submit()
	se = make_stock_entry(mr_name)
	se.company = mr.company
	for r in se.items:
		r.s_warehouse = r.s_warehouse or mr.set_warehouse or mr.items[0].warehouse
		r.cost_center = r.cost_center or frappe.db.get_value("Production Unit", plan.block, "cost_center")
	se.remarks = f"{MARK}: issued against {mr_name} for {plan.block}"
	se.insert(ignore_permissions=True)
	se.submit()
	return mr_name, se.name


def _apply(plan, qty, day, sup, crew, rng, material_request=None):
	planned = flt(plan.total_kg_required)
	short = planned and qty < planned - max(planned * 0.01, 0.5)
	doc = frappe.get_doc({"doctype": "Fertilizer Application", "block_fertilizer_plan": plan.name,
		"material_request": material_request, "block": plan.block, "fertilizer_product": plan.fertilizer_product,
		"application_date": day, "planned_quantity_kg": planned, "actual_quantity_applied_kg": round(qty, 1),
		"partial_reason": rng.choice(PARTIAL_REASONS) if short else None,
		"application_method": "Foliar Spray" if "oliar" in (frappe.db.get_value("Item", plan.fertilizer_product, "item_group") or "")
			else "Branding",
		"weather_conditions": rng.choice(["Dry / Sunny", "Dry / Sunny", "Light Cloud", "Light Rain"]),
		"supervisor": sup, "notes": MARK,
		"applicators": [{"employee": e} for e in crew]})
	doc.insert(ignore_permissions=True)
	doc.submit()
	return doc


def _store_request(reg, plan, sup, status, day, stock_entry=None):
	doc = frappe.get_doc({"doctype": "Fertilizer Store Request", "block_fertilizer_plan": plan.name, "farm": plan.farm,
		"company": plan.company, "quantity_requested_kg": plan.total_kg_required, "requested_by": sup, "request_date": day,
		"status": status, "stock_entry": stock_entry,
		"rejection_reason": "Held back: the block is due for a leaf-led review first." if status == "Rejected" else None})
	doc.insert(ignore_permissions=True)
	if status != "Requested":
		doc.submit()
	_track(reg, "Fertilizer Store Request", doc.name)


def _attendance(reg, farm, sup_user, day, crew, block, status="Present"):
	for emp in crew:
		if frappe.db.exists("Casual Labour Attendance", {"employee": emp, "date": day}):
			continue
		doc = frappe.get_doc({"doctype": "Casual Labour Attendance", "employee": emp, "date": day, "status": status,
			"farm": farm, "note": f"Block {block} ({MARK})" if block else MARK})
		doc.insert(ignore_permissions=True)
		if sup_user:
			doc.db_set("marked_by", sup_user, update_modified=False)
		_track(reg, "Casual Labour Attendance", doc.name)


def _work(reg, rng, farm, company, warehouse, programmes, people, now):
	"""Every round's fate, the stock that work needs, then the requests, issues and applications."""
	sups, users, teams, block_sup = people
	plans = frappe.get_all("Block Fertilizer Plan", filters={"fertilizer_programme": ("in", programmes), "docstatus": 1},
		fields=["name", "block", "farm", "company", "fertilizer_product", "fertilizer_product_name", "application_month",
			"application_year", "season", "total_kg_required"], order_by="block asc, application_month asc")
	start_year = cint(plans[0].application_year) if plans else now.year
	fates = []
	for p in plans:
		if flt(p.total_kg_required) <= 0:
			continue
		start = _month_start(p.application_month, start_year)
		fate = _fate(rng, start, now)
		qty = flt(p.total_kg_required) * _factor(rng) if fate == "applied" else flt(p.total_kg_required)
		last = min(_month_end(start), now)
		day = add_days(start, rng.randint(0, max((last - start).days, 0))) if start <= now else start
		fates.append((p, fate, qty, getdate(day)))

	need, prices = {}, {}
	for p, fate, qty, _d in fates:
		if fate in ("applied", "issued"):
			need[p.fertilizer_product] = need.get(p.fertilizer_product, 0) + qty * 1.12
	for item in need:
		vr = flt(frappe.db.get_value("Item", item, "valuation_rate")) or flt(frappe.db.get_value("Item", item, "last_purchase_rate")) or 100
		prices[item] = round(vr * rng.uniform(0.98, 1.12), 2)
	_receipt(reg, farm, company, warehouse, need, prices)

	counts, recent = {}, add_days(now, -75)
	for p, fate, qty, day in fates:
		sup = block_sup.get(p.block) or sups[0]
		team = teams.get(sup) or []
		crew = rng.sample(team, min(len(team), rng.randint(2, 4))) if team else []
		counts[fate] = counts.get(fate, 0) + 1
		if fate == "applied":
			mr = None
			if day >= recent:
				mr, se = _issue(p, p.total_kg_required, sup)
				if day.month == now.month and day.year == now.year:
					_store_request(reg, p, sup, "Issued", day, se)
			_apply(p, qty, day, sup, crew, rng, material_request=mr)
			_attendance(reg, farm, users.get(sup), day, crew, p.block)
		elif fate == "issued":
			mr, se = _issue(p, p.total_kg_required, sup)
			_store_request(reg, p, sup, "Issued", day, se)
		elif fate == "approved":
			mr = field.create_store_request(p.name, p.total_kg_required, employee=sup)["name"]
			_store_request(reg, p, sup, "Approved", day)
		elif fate == "requested":
			field.create_store_request(p.name, p.total_kg_required, employee=sup)
			_store_request(reg, p, sup, "Rejected" if rng.random() < 0.1 else "Requested", min(day, now))

	# today's register for every team on the farm
	statuses = ["Present"] * 7 + ["Half Day", "Absent", "On Leave"]
	for sup in sups:
		for emp in teams.get(sup) or []:
			_attendance(reg, farm, users.get(sup), now, [emp], None, rng.choice(statuses))
	return counts


def _corrections(reg, rng, programmes, people):
	from upandecnp.upandecnp.utils import corrections as C
	sups, users, _teams, _bs = people
	partial = frappe.get_all("Fertilizer Application", filters={"docstatus": 1, "applied_in_full": 0,
		"block_fertilizer_plan": ("in", frappe.get_all("Block Fertilizer Plan", filters={"fertilizer_programme": ("in", programmes)}, pluck="name"))},
		fields=["name", "planned_quantity_kg", "supervisor"], order_by="application_date desc", limit=4)
	made = []
	for i, a in enumerate(partial):
		cr = C.create_request("Application", a.name, a.planned_quantity_kg,
			"The full round went out; the short figure was typed before the last bags were counted.",
			users.get(a.supervisor) or frappe.session.user, a.supervisor)
		_track(reg, "Correction Request", cr.name)
		made.append(cr.name)
	if made:
		C.reject(made[0], "The store issue matches the recorded figure; keep it.")
	if len(made) > 1:
		C.approve(made[1], "Checked against the store issue.")
	return len(made)


def _budget(reg, programme, season, rate_factor):
	name = f"FB-{season}"
	if frappe.db.exists("Fertilizer Budget", name):
		return None
	doc = frappe.get_doc({"doctype": "Fertilizer Budget", "season": season, "fertilizer_programme": programme})
	doc.insert(ignore_permissions=True)
	_track(reg, "Fertilizer Budget", doc.name)
	doc.fetch_from_programme()
	doc.reload()
	plans = frappe.get_all("Block Fertilizer Plan", filters={"fertilizer_programme": programme}, pluck="name")
	applied = {}
	for r in frappe.get_all("Fertilizer Application", filters={"docstatus": 1, "block_fertilizer_plan": ("in", plans)},
			fields=["fertilizer_product", "actual_quantity_applied_kg"]):
		applied[r.fertilizer_product] = applied.get(r.fertilizer_product, 0) + flt(r.actual_quantity_applied_kg)
	for line in doc.budget_lines:
		price = flt(line.budgeted_unit_price) or flt(frappe.db.get_value("Item", line.fertilizer_product, "valuation_rate"))
		line.budgeted_unit_price = round(price, 2)
		line.actual_quantity_kg = round(applied.get(line.fertilizer_product, 0), 1)
		line.actual_unit_price = round(price * rate_factor.get(line.fertilizer_product, 1.05), 2)
	doc.delivery_cost_budget = round(sum(flt(l.planned_quantity_kg) for l in doc.budget_lines) * 1.5)
	doc.delivery_cost_actual = round(sum(flt(l.actual_quantity_kg) for l in doc.budget_lines) * 1.6)
	doc.save(ignore_permissions=True)
	doc.submit()
	return doc.name


# -- entry points ----------------------------------------------------------------------------------------

def seed(farm=None, reset=0):
	"""Seed every crop-nutrition farm (or one): see the module docstring. Returns what was made."""
	frappe.set_user("Administrator")
	if cint(reset):
		clear()
	reg = _reg()
	if reg:
		print("Crop Nutrition demo data is already seeded (clear() first, or seed(reset=1)).")
		return summary()
	frappe.flags.mute_emails = True
	now = getdate(today())
	start_year, season = _season(now)
	crops = _crop_sections()
	report = {"season": season, "farms": {}}
	if not crops:
		report["skipped"] = "No enabled Production Section uses crop nutrition (Production Section.uses_crop_nutrition)."
	found = _items_by_source()
	if crops and not {"N", "P"} <= set(found):
		report["skipped"] = "The site has no fertiliser Items for the basic N and P sources."
		crops = []
	try:
		products = _products(reg, found) if found else {}
		for f in _farms(farm, crops) if crops else []:
			rng = random.Random(f"{f}|{season}")
			company = frappe.db.get_value("Farm", f, "company")
			warehouse = _warehouse(f, company)
			sections = _farm_sections(f, crops)
			if not sections:
				continue
			out = report["farms"][f] = {"warehouse": warehouse, "sections": [s.name for s in sections], "programmes": []}
			by_crop = {}
			for s in sections:
				by_crop.setdefault(s.crop, []).append(s.name)
			first_profile = None
			for crop, secs in by_crop.items():
				blocks = production.block_names(farm=f, names=None)
				blocks = [b for b in blocks if production.section_of(b) in secs]
				cycles = _cycles(blocks)
				field_crops = sorted({c.field_crop for c in cycles if c.field_crop})
				varieties = sorted({c.variety for c in cycles if c.variety})
				profile = _profile(reg, crop, field_crops[0] if len(field_crops) == 1 else None, found, products)
				first_profile = first_profile or profile
				_settings_row(reg, f, warehouse, first_profile)
				rule_keys = {k for k, (src, it) in found.items()
					if it.name in {r.fertilizer_product for r in frappe.get_doc("Nutrition Profile", profile).nutrient_rules}}
				keys = {found[k][0][1] if k not in ("MOP", "SOP") else k for k in rule_keys}
				item_of = {k: found[k][1].name for k in found}
				calendar = _calendar(reg, f, season, start_year, keys, varieties, item_of)
				out["leaf_analyses"] = out.get("leaf_analyses", 0) + _leaf(reg, rng, blocks, season, start_year)
				programmes = []
				for sec in secs:
					if frappe.db.exists("Fertilizer Programme", {"farm": f, "season": season, "scope_section": sec, "docstatus": 1}):
						continue
					programmes.append(_build_programme(reg, f, season, profile, calendar, sec))
				out["programmes"] += programmes
				if programmes:
					people = _people(f, crop, blocks)
					out["work"] = _work(reg, rng, f, company, warehouse, programmes, people, now)
					out["corrections"] = _corrections(reg, rng, programmes, people)
					rate_factor = {}
					for r in frappe.get_all("Stock Entry Detail", filters={"parent": ("in", reg.get("Stock Entry", []))},
							fields=["item_code", "basic_rate"]):
						vr = flt(frappe.db.get_value("Item", r.item_code, "valuation_rate"))
						rate_factor[r.item_code] = flt(r.basic_rate) / vr if vr else 1
					largest = max(programmes, key=lambda p: frappe.db.count("Block Fertilizer Plan", {"fertilizer_programme": p}))
					out["budget"] = _budget(reg, largest, season, rate_factor)
					# next season, started in the builder but not yet signed: what the planner works on now
					next_season = f"{start_year + 1}/{start_year + 2}"
					nxt_cal = _calendar(reg, f, next_season, start_year + 1, keys, varieties, item_of)
					out["draft"] = _build_programme(reg, f, next_season, profile, nxt_cal, secs[0], submit=False)
				out["fertigation"] = out.get("fertigation", 0) + _fertigation(reg, crop, f, varieties,
					frappe.get_all("Item", filters={"disabled": 0}, fields=["name", "item_name"]))
		report["section_fertigation"] = _section_fertigation(reg,
			frappe.get_all("Item", filters={"disabled": 0}, fields=["name", "item_name"]), set(crops))
		_save_reg(reg)
		frappe.db.commit()
	except Exception:
		frappe.db.rollback()
		frappe.flags.pop("cnp_farm_rows", None)
		raise
	finally:
		frappe.flags.mute_emails = False
	report["made"] = summary(print_it=False)
	print(json.dumps(report, indent=1, default=str))
	return report


def _derived(reg):
	"""What hangs off the seeded programmes."""
	progs = reg.get("Fertilizer Programme", [])
	plans = frappe.get_all("Block Fertilizer Plan", filters={"fertilizer_programme": ("in", progs)}, pluck="name") if progs else []
	apps = frappe.get_all("Fertilizer Application", filters={"block_fertilizer_plan": ("in", plans)},
		fields=["name", "docstatus", "stock_entry", "material_request"], order_by="creation desc") if plans else []
	mrs = set(reg.get("Material Request", []))
	if progs and frappe.db.has_column("Material Request", "custom_fertilizer_programme"):
		mrs |= set(frappe.get_all("Material Request", filters={"custom_fertilizer_programme": ("in", progs)}, pluck="name"))
	ses = set()
	if mrs:
		ses |= set(frappe.get_all("Stock Entry Detail", filters={"material_request": ("in", list(mrs))}, pluck="parent"))
	ses |= {a.stock_entry for a in apps if a.stock_entry}
	fsrs = set(reg.get("Fertilizer Store Request", []))
	if plans:
		fsrs |= set(frappe.get_all("Fertilizer Store Request", filters={"block_fertilizer_plan": ("in", plans)}, pluck="name"))
		ses |= set(frappe.get_all("Fertilizer Store Request", filters={"name": ("in", list(fsrs) or [""]), "stock_entry": ("is", "set")}, pluck="stock_entry"))
	crs = set(reg.get("Correction Request", []))
	if plans:
		crs |= set(frappe.get_all("Correction Request", filters={"block_fertilizer_plan": ("in", plans)}, pluck="name"))
	return frappe._dict(programmes=progs, plans=plans, apps=apps, mrs=sorted(mrs), ses=sorted(ses - set(reg.get("Stock Entry", []))),
		fsrs=sorted(fsrs), crs=sorted(crs))


def _drop(doctype, name):
	"""Cancel and delete one record, committed on its own (retried when the site's other work deadlocks it)."""
	for attempt in range(4):
		try:
			if not frappe.db.exists(doctype, name):
				return
			doc = frappe.get_doc(doctype, name)
			if doc.docstatus == 1:
				doc.flags.ignore_links = True
				doc.flags.ignore_permissions = True
				doc.cancel()
			# delete_doc queues delete_dynamic_links for a worker unless frappe.in_test; run it here instead, so a
			# site without workers (or a full queue) does not stop the clear
			in_test, frappe.in_test = frappe.in_test, True
			try:
				frappe.delete_doc(doctype, name, ignore_permissions=True, force=True, delete_permanently=True)
			finally:
				frappe.in_test = in_test
			frappe.db.commit()
			return
		except (frappe.QueryDeadlockError, frappe.QueryTimeoutError, frappe.TimestampMismatchError):
			frappe.db.rollback()
			if attempt == 3:
				raise
			import time
			time.sleep(1 + attempt * 2)


def clear():
	"""Remove exactly what seed() made (by the registry and the links to the seeded programmes)."""
	frappe.set_user("Administrator")
	reg = _reg()
	if not reg:
		print("No Crop Nutrition demo data to clear.")
		return {}
	# What hangs off the programmes is written into the registry first, so a clear that stops part way (each
	# record is committed as it goes) can simply be run again and still finds the stock entries it has not reached.
	d = _derived(reg)
	done = reg.get("_clear") or {}
	for k in ("crs", "fsrs", "ses", "mrs", "plans"):
		d[k] = sorted(set(d[k]) | set(done.get(k, [])))
	d.apps = d.apps + [frappe._dict(name=n) for n in done.get("apps", []) if n not in {a.name for a in d.apps}]
	reg["_clear"] = {k: d[k] for k in ("crs", "fsrs", "ses", "mrs", "plans")}
	reg["_clear"]["apps"] = [a.name for a in d.apps]
	_save_reg(reg)
	frappe.db.commit()
	frappe.flags.mute_emails = True
	try:
		for name in d.crs:
			frappe.db.delete("Notification Log", {"document_type": "Correction Request", "document_name": name})
			_drop("Correction Request", name)
		for a in d.apps:  # newest first: a corrected application's replacement goes before its original
			_drop("Fertilizer Application", a.name)
		for name in d.fsrs:
			_drop("Fertilizer Store Request", name)
		for name in d.ses:
			_drop("Stock Entry", name)
		for name in d.mrs:
			_drop("Material Request", name)
		for name in reg.get("Fertilizer Budget", []):
			_drop("Fertilizer Budget", name)
		for name in d.programmes:
			if frappe.db.exists("Fertilizer Programme", name) and frappe.db.get_value("Fertilizer Programme", name, "docstatus") == 1:
				doc = frappe.get_doc("Fertilizer Programme", name)
				doc.flags.ignore_links = True
				doc.cancel()
				frappe.db.commit()
		for name in d.plans:
			_drop("Block Fertilizer Plan", name)
		for name in d.programmes:
			_drop("Fertilizer Programme", name)
		for dt in ("Leaf Analysis", "Nutrition Calendar", "Fertigation Programme", "Leaf Analysis Norm", "Stock Entry",
				"Casual Labour Attendance"):
			for name in reg.get(dt, []):
				_drop(dt, name)
		farms = set(reg.get("settings_farms", []))
		profiles = set(reg.get("Nutrition Profile", []))
		# the settings rows by themselves (a full save of the single trips over its modified stamp after this much work)
		settings = "Crop Nutrition Planning Settings"
		if farms:
			frappe.db.delete("Crop Nutrition Farm", {"parent": settings, "parenttype": settings, "farm": ("in", list(farms))})
		if profiles:
			frappe.db.set_value("Crop Nutrition Farm", {"parent": settings, "default_profile": ("in", list(profiles))},
				"default_profile", None, update_modified=False)
		frappe.clear_document_cache(settings, settings)
		frappe.flags.pop("cnp_farm_rows", None)
		for name in profiles:
			_drop("Nutrition Profile", name)
		for name in reg.get("Fertilizer Product", []):
			_drop("Fertilizer Product", name)
		_save_reg({})
		frappe.db.commit()
	except Exception:
		frappe.db.rollback()
		raise
	finally:
		frappe.flags.mute_emails = False
	print("Crop Nutrition demo data cleared.")
	return {"cleared": {k: len(v) for k, v in reg.items() if not k.startswith("_")}}


def summary(print_it=True):
	"""Counts of what the seed made, per doctype."""
	reg = _reg()
	if not reg:
		return {}
	d = _derived(reg)
	out = {k: len(v) for k, v in reg.items() if not k.startswith("_")}
	out.update({"Block Fertilizer Plan": len(d.plans), "Fertilizer Application": len([a for a in d.apps if a.docstatus == 1]),
		"Material Request": len(d.mrs), "Stock Entry (issues)": len(d.ses), "Fertilizer Store Request": len(d.fsrs),
		"Correction Request": len(d.crs)})
	if print_it:
		print(json.dumps(out, indent=1))
	return out
