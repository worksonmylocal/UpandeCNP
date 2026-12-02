"""Chemistry of the tank: compounds and their structures, what a mix releases in water, and which ions clash.

Everything here reads data, nothing is written per client:
- a Chemical Compound carries its formula, mass, structure (cached from PubChem) and the ions it releases;
- a Fertilizer Product (or an Item used as fertiliser) lists its compounds by % of its weight;
- a Compound Compatibility Rule names two ions (or one, with a pH condition) and what happens when they meet.

PubChem is called from the server only, with nothing but the compound's name or CID, and only while the
"Look up structures on PubChem" setting is on. What it returns is kept on the record, so the browser never
calls it.
"""

import itertools
from urllib.parse import quote

import frappe
from frappe import _
from frappe.utils import cint, flt, now_datetime

from upandecnp.upandecnp.app_api import run

SETTINGS = "Crop Nutrition Planning Settings"
COMPOUND = "Chemical Compound"
RULE = "Compound Compatibility Rule"
PUBCHEM = "https://pubchem.ncbi.nlm.nih.gov/rest/pug"
TIMEOUT = 20
SEVERITY_WEIGHT = {"Severe": 10, "Caution": 3, "Info": 0}
ITEM_PREFIX = "item:"
# Once both stocks are injected their ions meet diluted. A two-ion rule still clashes in the water line when the two
# concentrations multiplied (mmol/L x mmol/L) exceed the rule's own "Clashes in the line above", or, when that is
# empty, this default for its severity: about gypsum's solubility product (4.9e-5 mol2/L2, ~50 mmol2/L2) for a
# severe rule, three times that for a caution. A rule of thumb, not an equilibrium: no activities, no speciation.
LINE_LIMIT = {"Severe": 50.0, "Caution": 150.0}


# -- PubChem -------------------------------------------------------------------------------------------

def lookup_enabled():
	"""The "Look up structures on PubChem" setting (on unless switched off)."""
	value = frappe.db.get_single_value(SETTINGS, "lookup_pubchem")
	return value is None or bool(cint(value))


def _get(path, as_json=True):
	"""One PUG REST call. None when PubChem has no such record (404); raises on anything else."""
	import requests

	r = requests.get(f"{PUBCHEM}/{path}", timeout=TIMEOUT, headers={"User-Agent": "upandecnp-chemistry/1.0"})
	if r.status_code == 404:
		return None
	r.raise_for_status()
	return r.json() if as_json else r.text


def fetch_pubchem(query):
	"""The compound PubChem knows by this name or CID: {cid, formula, molar_mass, smiles, iupac_name, sdf, dim}, or None.

	Only `query` leaves the server. The structure is the 3D conformer when PubChem has one, else the 2D drawing
	(salts and single ions have no 3D conformer)."""
	query = str(query or "").strip()
	if not query:
		return None
	ns = "cid" if query.isdigit() else "name"
	props = _get(f"compound/{ns}/{quote(query, safe='')}/property/MolecularFormula,MolecularWeight,SMILES,IUPACName/JSON")
	rows = ((props or {}).get("PropertyTable") or {}).get("Properties") or []
	if not rows:
		return None
	p = rows[0]
	cid = cint(p.get("CID"))
	out = {
		"cid": cid,
		"formula": p.get("MolecularFormula"),
		"molar_mass": flt(p.get("MolecularWeight")),
		# PubChem renamed its SMILES properties in 2025; older answers carry the old names
		"smiles": p.get("SMILES") or p.get("IsomericSMILES") or p.get("CanonicalSMILES") or p.get("ConnectivitySMILES"),
		"iupac_name": p.get("IUPACName"),
		"sdf": None,
		"dim": "",
	}
	for dim in ("3d", "2d"):
		sdf = _get(f"compound/cid/{cid}/SDF?record_type={dim}", as_json=False)
		if sdf and ("V2000" in sdf or "V3000" in sdf):
			out["sdf"], out["dim"] = sdf, dim.upper()
			break
	return out


def apply_pubchem(doc, data):
	"""Fill a Chemical Compound from a fetch_pubchem answer (what the agronomist typed is kept)."""
	doc.pubchem_cid = data["cid"]
	doc.formula = data["formula"] or doc.formula
	doc.molar_mass = data["molar_mass"] or doc.molar_mass
	doc.smiles = data["smiles"] or doc.smiles
	doc.iupac_name = (data["iupac_name"] or "")[:140] or doc.iupac_name
	if data["sdf"]:
		doc.structure_sdf = data["sdf"]
		doc.structure_dim = data["dim"]
		doc.structure_fetched_on = now_datetime()
	return doc


def _existing(query):
	query = str(query or "").strip()
	if query.isdigit():
		return frappe.db.get_value(COMPOUND, {"pubchem_cid": cint(query)}, "name")
	return frappe.db.get_value(COMPOUND, {"compound_name": query}, "name")


@frappe.whitelist(methods=["POST"])
@run
def lookup_compound(query, refresh=0):
	"""Bring a compound in from PubChem by name or CID, or refresh one already here. Answers {name}."""
	if not lookup_enabled():
		frappe.throw(_("Looking up structures on PubChem is switched off in the crop nutrition settings."))
	name = _existing(query)
	if name:
		frappe.has_permission(COMPOUND, "write", doc=name, throw=True)
		doc = frappe.get_doc(COMPOUND, name)
		if doc.structure_sdf and not cint(refresh):
			return {"name": name}
	else:
		frappe.has_permission(COMPOUND, "create", throw=True)
		doc = None
	try:
		data = fetch_pubchem(doc.pubchem_cid or doc.compound_name if doc else query)
	except Exception:
		frappe.log_error(title="PubChem lookup failed")
		frappe.throw(_("PubChem could not be reached. Try again later, or fill the compound in by hand."))
	if not data:
		frappe.throw(_("PubChem has no compound called {0}.").format(query))
	if not doc:
		name = _existing(data["cid"])
		doc = frappe.get_doc(COMPOUND, name) if name else frappe.new_doc(COMPOUND)
		if not name:
			doc.compound_name = str(query).strip() if not str(query).strip().isdigit() else (data["iupac_name"] or f"CID {data['cid']}")
	apply_pubchem(doc, data)
	if doc.is_new():
		doc.insert()
	else:
		doc.save()
	return {"name": doc.name}


# -- reading compounds ---------------------------------------------------------------------------------

@frappe.whitelist(methods=["POST"])
@run
def list_compounds(search=None):
	frappe.has_permission(COMPOUND, "read", throw=True)
	filters = None
	or_filters = None
	if search:
		like = f"%{search}%"
		or_filters = [["compound_name", "like", like], ["display_formula", "like", like], ["formula", "like", like]]
	rows = frappe.get_all(COMPOUND, filters=filters, or_filters=or_filters,
		fields=["name", "formula", "display_formula", "kind", "charge", "pubchem_cid", "molar_mass", "structure_dim"],
		order_by="kind asc, compound_name asc", limit_page_length=500)
	return {"rows": rows, "lookup_enabled": lookup_enabled(), "can_write": bool(frappe.has_permission(COMPOUND, "write"))}


@frappe.whitelist(methods=["POST"])
@run
def get_compound(name):
	frappe.has_permission(COMPOUND, "read", doc=name, throw=True)
	doc = frappe.get_doc(COMPOUND, name)
	symbols = _symbols([r.ion for r in doc.ions])
	products = frappe.get_all("Fertilizer Product Compound", filters={"compound": name, "parenttype": "Fertilizer Product"},
		fields=["parent", "percent"])
	names = dict(frappe.get_all("Fertilizer Product", filters={"name": ["in", [p.parent for p in products]]},
		fields=["name", "product_name"], as_list=True)) if products else {}
	return {
		"name": doc.name, "formula": doc.formula, "display_formula": doc.display_formula, "kind": doc.kind,
		"charge": cint(doc.charge), "pubchem_cid": doc.pubchem_cid or None, "molar_mass": doc.molar_mass or None,
		"structure_dim": doc.structure_dim, "smiles": doc.smiles, "iupac_name": doc.iupac_name, "notes": doc.notes,
		"sdf": doc.structure_sdf,
		"ions": [{"ion": r.ion, "symbol": symbols.get(r.ion, {}).get("symbol") or r.ion, "charge": cint(r.charge),
			"moles_per_mole": flt(r.moles_per_mole)} for r in doc.ions],
		"products": [{"product": p.parent, "product_name": names.get(p.parent), "percent": flt(p.percent)} for p in products],
		"can_lookup": lookup_enabled() and bool(frappe.has_permission(COMPOUND, "write")),
	}


def _symbols(names):
	"""{compound: {symbol, charge, molar_mass, sdf_dim}} for these compounds."""
	names = list({n for n in names if n})
	if not names:
		return {}
	rows = frappe.get_all(COMPOUND, filters={"name": ["in", names]},
		fields=["name", "display_formula", "formula", "charge", "molar_mass"])
	return {r.name: {"symbol": r.display_formula or r.formula or r.name, "charge": cint(r.charge), "molar_mass": flt(r.molar_mass)}
		for r in rows}


# -- the mix -------------------------------------------------------------------------------------------

def _composition(key):
	"""[(compound, percent)] of a Fertilizer Product, or of an Item ("item:<code>") with its own composition."""
	if key.startswith(ITEM_PREFIX):
		parenttype, parent = "Item", key[len(ITEM_PREFIX):]
	else:
		parenttype, parent = "Fertilizer Product", key
	return [(r.compound, flt(r.percent)) for r in frappe.get_all("Fertilizer Product Compound",
		filters={"parenttype": parenttype, "parent": parent}, fields=["compound", "percent"], order_by="idx asc")]


def _label(key):
	if key.startswith(ITEM_PREFIX):
		code = key[len(ITEM_PREFIX):]
		return frappe.db.get_value("Item", code, "item_name") or code
	return frappe.db.get_value("Fertilizer Product", key, "product_name") or key


def _dissociation(compounds):
	"""{compound: (molar_mass, [(ion, moles_per_mole)])}"""
	if not compounds:
		return {}
	mm = dict(frappe.get_all(COMPOUND, filters={"name": ["in", list(compounds)]}, fields=["name", "molar_mass"], as_list=True))
	out = {c: (flt(mm.get(c)), []) for c in compounds}
	for r in frappe.get_all("Chemical Compound Ion", filters={"parenttype": COMPOUND, "parent": ["in", list(compounds)]},
			fields=["parent", "ion", "moles_per_mole"], order_by="idx asc"):
		out[r.parent][1].append((r.ion, flt(r.moles_per_mole)))
	return out


def product_ions(key, kg, volume_l, cache=None):
	"""{ion: mmol per litre} that `kg` of a product releases in `volume_l` litres; None when it has no composition."""
	comp = _composition(key)
	if not comp:
		return None
	diss = _dissociation({c for c, _p in comp})
	out = {}
	for compound, pct in comp:
		mm, ions = diss.get(compound, (0, []))
		if not mm:
			continue
		mol = flt(kg) * pct / 100.0 * 1000.0 / mm
		for ion, n in ions:
			out[ion] = out.get(ion, 0) + mol * n * 1000.0 / volume_l
	return out


def _rules():
	return frappe.get_all(RULE, filters={"enabled": 1},
		fields=["name", "ion_a", "ion_b", "effect", "severity", "advice", "product_formed", "ph_above", "ph_below",
			"ion_product_limit"],
		order_by="creation asc, name asc")


def _ph_note(rule):
	if rule.ph_above and rule.ph_below:
		return _("when the pH is between {0} and {1}").format(flt(rule.ph_below), flt(rule.ph_above))
	if rule.ph_above:
		return _("when the pH is above {0}").format(flt(rule.ph_above))
	if rule.ph_below:
		return _("when the pH is below {0}").format(flt(rule.ph_below))
	return None


def _ph_state(rule, ph):
	"""(applies, conditional): a rule with a pH condition applies when the tank's pH meets it; with no pH given it
	is reported as conditional."""
	if not rule.ph_above and not rule.ph_below:
		return True, False
	if ph in (None, ""):
		return True, True
	ph = flt(ph)
	if rule.ph_above and ph <= flt(rule.ph_above):
		return False, False
	if rule.ph_below and ph >= flt(rule.ph_below):
		return False, False
	return True, False


def tank_hits(by_product, ph, rules, symbols):
	"""The rules a tank's products trigger. `by_product` is {product: set(ions)}."""
	hits = []
	for rule in rules:
		a = [p for p, ions in by_product.items() if rule.ion_a in ions]
		b = [p for p, ions in by_product.items() if rule.ion_b in ions] if rule.ion_b else []
		if not a or (rule.ion_b and not b):
			continue
		applies, conditional = _ph_state(rule, ph)
		if not applies:
			continue
		hits.append({
			"rule": rule.name, "ion_a": rule.ion_a, "ion_b": rule.ion_b,
			"symbol_a": symbols.get(rule.ion_a, {}).get("symbol") or rule.ion_a,
			"symbol_b": (symbols.get(rule.ion_b, {}).get("symbol") or rule.ion_b) if rule.ion_b else None,
			"effect": rule.effect, "severity": rule.severity, "advice": rule.advice, "product_formed": rule.product_formed,
			"conditional": conditional, "ph_note": _ph_note(rule), "products_a": a, "products_b": b,
		})
	order = {"Severe": 0, "Caution": 1, "Info": 2}
	hits.sort(key=lambda h: (h["conditional"], order.get(h["severity"], 3)))
	return hits


def line_limit(rule):
	"""The ion product (mmol/L x mmol/L) above which a two-ion rule still clashes diluted in the line; None: never."""
	return flt(rule.get("ion_product_limit")) or LINE_LIMIT.get(rule.severity)


def line_hits(field, rules, symbols):
	"""The two-ion rules whose ions both reach the water line after injection (`field` is {ion: mmol/L}), each with
	the ion product there and whether it is over the rule's limit, worst first."""
	hits = []
	for rule in rules:
		if not rule.ion_b or rule.ion_a not in field or rule.ion_b not in field:
			continue
		a, b = field[rule.ion_a], field[rule.ion_b]
		limit = line_limit(rule)
		product = a * b
		hits.append({
			"rule": rule.name, "ion_a": rule.ion_a, "ion_b": rule.ion_b,
			"symbol_a": symbols.get(rule.ion_a, {}).get("symbol") or rule.ion_a,
			"symbol_b": symbols.get(rule.ion_b, {}).get("symbol") or rule.ion_b,
			"effect": rule.effect, "severity": rule.severity, "advice": rule.advice, "product_formed": rule.product_formed,
			"conditional": bool(rule.ph_above or rule.ph_below), "ph_note": _ph_note(rule),
			"mmol_a": round(a, 4), "mmol_b": round(b, 4), "ion_product": round(product, 4),
			"limit": limit, "clashes": bool(limit) and product > limit,
		})
	order = {"Severe": 0, "Caution": 1, "Info": 2}
	hits.sort(key=lambda h: (not h["clashes"], h["conditional"], order.get(h["severity"], 3), -h["ion_product"]))
	return hits


def _ions_out(conc, symbols):
	out = []
	for ion, mmol in conc.items():
		s = symbols.get(ion, {})
		z = cint(s.get("charge"))
		out.append({"ion": ion, "symbol": s.get("symbol") or ion, "charge": z, "mmol_l": round(mmol, 3),
			"meq_l": round(mmol * abs(z), 3), "g_l": round(mmol * flt(s.get("molar_mass")) / 1000.0, 4)})
	out.sort(key=lambda r: (-1 if r["charge"] > 0 else (1 if r["charge"] < 0 else 2), -r["mmol_l"]))
	return out


def ec_estimate(ions):
	"""EC in mS/cm from the cations' meq/L (the usual rule of thumb: 10 meq/L of cations ~ 1 mS/cm)."""
	return round(sum(r["meq_l"] for r in ions if r["charge"] > 0) / 10.0, 2)


def _pair_weight(ions_p, ions_q, rules):
	"""How badly two products clash in one tank (two-ion rules without a pH condition count in full)."""
	w = 0
	for r in rules:
		if not r.ion_b:
			continue
		if (r.ion_a in ions_p and r.ion_b in ions_q) or (r.ion_b in ions_p and r.ion_a in ions_q):
			w += SEVERITY_WEIGHT.get(r.severity, 0) if not (r.ph_above or r.ph_below) else 1
	return w


def suggest_split(products, current, kg, rules):
	"""Products into A and B so the fewest clashing pairs share a tank; ties keep products where they are, then
	balance the weight. `products` is {key: set(ions)}, `current` {key: "A"|"B"}."""
	keys = list(products)
	w = {(p, q): _pair_weight(products[p], products[q], rules) for p, q in itertools.combinations(keys, 2)}

	def cost(assign):
		clash = sum(v for (p, q), v in w.items() if assign[p] == assign[q])
		moved = sum(1 for k in keys if assign[k] != current.get(k, "A"))
		a = sum(kg.get(k, 0) for k in keys if assign[k] == "A")
		b = sum(kg.get(k, 0) for k in keys if assign[k] == "B")
		return (clash, moved, abs(a - b))

	if len(keys) <= 16:
		best = None
		for bits in itertools.product("AB", repeat=len(keys)):
			assign = dict(zip(keys, bits))
			c = cost(assign)
			if best is None or c < best[0]:
				best = (c, assign)
		return best[1]
	# many products: start where they are and move one at a time while it helps
	assign = {k: current.get(k, "A") for k in keys}
	improved = True
	while improved:
		improved = False
		for k in keys:
			trial = dict(assign, **{k: "B" if assign[k] == "A" else "A"})
			if cost(trial) < cost(assign):
				assign, improved = trial, True
	return assign


def _counted(hits):
	return sum(1 for h in hits if h["ion_b"] and not h["conditional"] and h["severity"] != "Info")


@frappe.whitelist(methods=["POST"])
@run
def analyse_mix(tanks, dilution=100):
	"""What a set of stock tanks releases, which ions clash, and how to split the products between A and B.

	`tanks`: [{tank: "A"|"B", volume_l, ph?, lines: [{product, kg? , pct?}]}]. `pct` is % weight per volume of the
	tank (kg = pct / 100 x litres). `product` is a Fertilizer Product, or "item:<Item code>" for an Item with its
	own composition. `dilution`: each stock is injected at 1 part in `dilution`. `field.rules` are the two-ion rules
	whose ions meet in the water line, with whether they still clash there diluted (see LINE_LIMIT)."""
	frappe.has_permission("Fertilizer Product", "read", throw=True)
	tanks = frappe.parse_json(tanks) if isinstance(tanks, str) else (tanks or [])
	dilution = max(flt(dilution) or 100, 1)
	rules = _rules()
	per_tank, all_ions, unmapped, kg_of, where, product_ion_sets = [], set(), [], {}, {}, {}
	for t in tanks:
		tank = "B" if str(t.get("tank")).upper() == "B" else "A"
		vol = flt(t.get("volume_l")) or 1000
		conc, products, by_product = {}, [], {}
		for line in t.get("lines") or []:
			key = str(line.get("product") or "").strip()
			if not key:
				continue
			kg = flt(line.get("kg")) if line.get("kg") not in (None, "") else flt(line.get("pct")) / 100.0 * vol
			ions = product_ions(key, kg, vol)
			label = _label(key)
			products.append({"product": key, "label": label, "kg": round(kg, 3), "mapped": ions is not None})
			if ions is None:
				unmapped.append(label)
				continue
			for ion, c in ions.items():
				conc[ion] = conc.get(ion, 0) + c
			by_product[key] = set(ions)
			product_ion_sets[key] = product_ion_sets.get(key, set()) | set(ions)
			kg_of[key] = kg_of.get(key, 0) + kg
			where[key] = tank
			all_ions |= set(ions)
		per_tank.append((tank, vol, t.get("ph"), products, conc, by_product))

	symbols = _symbols(all_ions | {r.ion_a for r in rules} | {r.ion_b for r in rules if r.ion_b})
	out_tanks, field = [], {}
	for tank, vol, ph, products, conc, by_product in per_tank:
		ions = _ions_out(conc, symbols)
		hits = tank_hits(by_product, ph, rules, symbols)
		out_tanks.append({"tank": tank, "volume_l": vol, "ph": flt(ph) if ph not in (None, "") else None,
			"kg_total": round(sum(p["kg"] for p in products), 3), "products": products, "ions": ions,
			"ec_ms": ec_estimate(ions), "rules": hits})
		for ion, c in conc.items():
			field[ion] = field.get(ion, 0) + c / dilution
	field_ions = _ions_out(field, symbols)

	# the split: which tank each product should go in
	assign = suggest_split(product_ion_sets, where, kg_of, rules) if product_ion_sets else {}
	after = 0
	for tank in ("A", "B"):
		ph = next((t[2] for t in per_tank if t[0] == tank), None)
		after += _counted(tank_hits({k: product_ion_sets[k] for k, v in assign.items() if v == tank}, ph, rules, symbols))
	now = sum(_counted(t["rules"]) for t in out_tanks)
	remaining = sorted({h["rule"] for t in out_tanks for h in t["rules"] if not h["conditional"] and h["severity"] != "Info"
		and (not h["ion_b"] or set(h["products_a"]) & set(h["products_b"]))})
	labels = {p["product"]: p["label"] for t in out_tanks for p in t["products"]}
	return {
		"tanks": out_tanks,
		"field": {"dilution": dilution, "ions": field_ions, "ec_ms": ec_estimate(field_ions),
			"rules": line_hits(field, rules, symbols)},
		"split": {
			"A": [k for k, v in assign.items() if v == "A"], "B": [k for k, v in assign.items() if v == "B"],
			"moves": [{"product": k, "label": labels.get(k, k), "from": where[k], "to": v} for k, v in assign.items() if v != where.get(k)],
			"clashes_now": now, "clashes_after": after, "remaining": remaining,
		},
		"unmapped": sorted(set(unmapped)),
		"products": [{"key": k, "label": v} for k, v in labels.items()],
	}


@frappe.whitelist(methods=["POST"])
@run
def mix_products():
	"""What can go into a tank: the fertiliser products (and Items with their own composition), the ions each
	releases, and the enabled two-ion rules (so the lab can offer an example of a clash from this site's own data)."""
	frappe.has_permission("Fertilizer Product", "read", throw=True)
	comp = frappe.get_all("Fertilizer Product Compound", filters={"parenttype": ["in", ["Fertilizer Product", "Item"]]},
		fields=["parenttype", "parent", "compound"])
	diss = _dissociation({r.compound for r in comp})
	ions = {}
	for r in comp:
		key = r.parent if r.parenttype == "Fertilizer Product" else ITEM_PREFIX + r.parent
		ions.setdefault(key, set()).update(i for i, _n in diss.get(r.compound, (0, []))[1])
	rows = [{"key": p.name, "label": p.product_name or p.name, "nutrient": p.nutrient, "mapped": p.name in ions,
		"ions": sorted(ions.get(p.name, []))}
		for p in frappe.get_all("Fertilizer Product", filters={"disabled": 0}, fields=["name", "product_name", "nutrient"], order_by="product_name asc")]
	for key in sorted(k for k in ions if k.startswith(ITEM_PREFIX)):
		code = key[len(ITEM_PREFIX):]
		rows.append({"key": key, "label": frappe.db.get_value("Item", code, "item_name") or code, "nutrient": None, "mapped": True,
			"ions": sorted(ions[key])})
	rules = [{"rule": r.name, "ion_a": r.ion_a, "ion_b": r.ion_b, "severity": r.severity} for r in _rules() if r.ion_b]
	return {"rows": rows, "rules": rules}
