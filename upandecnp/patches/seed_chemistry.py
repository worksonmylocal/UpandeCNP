"""Seed the common fertigation compounds, their ions and the standard tank-mix clashes, and map the fertiliser
products whose names clearly name a compound (upandecnp.upandecnp.chemistry_seed)."""

import frappe


def execute():
	for dt in ("Chemical Compound", "Chemical Compound Ion", "Compound Compatibility Rule", "Fertilizer Product Compound",
			"Fertilizer Product", "Crop Nutrition Planning Settings"):
		frappe.reload_doc("upandecnp", "doctype", frappe.scrub(dt))
	from upandecnp.upandecnp.chemistry_seed import seed

	seed(verbose=True)
