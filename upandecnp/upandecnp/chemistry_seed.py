"""Seed the common fertigation compounds, their ions and the standard clashes (data/chemistry_seed.json), and map
fertiliser products to them by name. Generic: nothing here belongs to one farm. Only what is missing is created, so
an agronomist's edits are never overwritten; structures come through the PubChem lookup when it is switched on."""

import json
import os
import time

import frappe
from frappe.utils import flt

from upandecnp.upandecnp import chemistry

SEED = os.path.join(os.path.dirname(__file__), "data", "chemistry_seed.json")


def load():
	with open(SEED) as fh:
		return json.load(fh)


def seed(lookup=True, verbose=False):
	data = load()
	say = print if verbose else (lambda *a, **k: None)
	if not frappe.db.sql("select 1 from `tabSingles` where doctype=%s and field='lookup_pubchem'", chemistry.SETTINGS):
		frappe.db.set_single_value(chemistry.SETTINGS, "lookup_pubchem", 1)
	lookup = lookup and chemistry.lookup_enabled()
	reachable = True
	created = looked_up = 0
	for c in data["compounds"]:
		name = c["name"]
		doc = frappe.get_doc(chemistry.COMPOUND, name) if frappe.db.exists(chemistry.COMPOUND, name) else None
		if doc and doc.structure_sdf and doc.molar_mass:
			continue
		if not doc:
			doc = frappe.new_doc(chemistry.COMPOUND)
			doc.compound_name = name
			doc.kind = c.get("kind") or "Salt"
			doc.display_formula = c.get("display")
			doc.charge = c.get("charge") or 0
			doc.notes = c.get("notes")
			created += 1
		if lookup and reachable:
			try:
				found = chemistry.fetch_pubchem(name)
				time.sleep(0.25)  # PubChem asks for at most 5 requests a second
			except Exception as e:
				say(f"PubChem unreachable ({e}); compounds are seeded without structures")
				reachable, found = False, None
			if found:
				chemistry.apply_pubchem(doc, found)
				looked_up += 1
		if not doc.molar_mass:
			doc.molar_mass = flt(c.get("molar_mass"))
		doc.flags.ignore_permissions = True
		doc.save() if not doc.is_new() else doc.insert()
		say(f"{name}: {doc.structure_dim or 'no structure'}")

	# what each releases in water, once every ion exists
	for c in data["compounds"]:
		if not c.get("ions"):
			continue
		doc = frappe.get_doc(chemistry.COMPOUND, c["name"])
		if doc.ions:
			continue
		for ion, n in c["ions"]:
			doc.append("ions", {"ion": ion, "moles_per_mole": n,
				"charge": frappe.db.get_value(chemistry.COMPOUND, ion, "charge") or 0})
		doc.flags.ignore_permissions = True
		doc.save()

	rules = 0
	for r in data["rules"]:
		if frappe.db.exists(chemistry.RULE, r["rule_name"]):
			continue
		frappe.get_doc({"doctype": chemistry.RULE, "enabled": 1, **r}).insert(ignore_permissions=True)
		rules += 1

	mapped = map_products(data["product_matches"])
	say(f"compounds created {created}, looked up {looked_up}, rules {rules}, products mapped {mapped}")
	return {"created": created, "looked_up": looked_up, "rules": rules, "mapped": mapped}


def map_products(matches):
	"""Give each Fertilizer Product with no composition yet the compounds its name clearly names."""
	n = 0
	for p in frappe.get_all("Fertilizer Product", fields=["name", "product_name"]):
		doc = frappe.get_doc("Fertilizer Product", p.name)
		if doc.get("compounds"):
			continue
		text = f"{p.name} {p.product_name or ''}".lower()
		hit = next((m for m in matches if any(term in text for term in m["match"])), None)
		if not hit or not all(frappe.db.exists(chemistry.COMPOUND, c) for c, _pct in hit["compounds"]):
			continue
		for compound, pct in hit["compounds"]:
			doc.append("compounds", {"compound": compound, "percent": pct})
		doc.flags.ignore_permissions = True
		doc.save()
		n += 1
	return n
