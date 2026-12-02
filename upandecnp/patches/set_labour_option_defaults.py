"""Crop Nutrition Planning Settings is a single: a field added to it reads empty (a Check reads 0) until someone
saves it. Give the labour options their documented defaults where the site has never set them."""

import frappe

SETTINGS = "Crop Nutrition Planning Settings"
FIELDS = ("labour_monthly_rounds", "labour_round_week", "labour_follow_production", "labour_person_days")


def execute():
	meta = frappe.get_meta(SETTINGS)
	for f in FIELDS:
		df = meta.get_field(f)
		if not df or df.default is None:
			continue
		if frappe.db.exists("Singles", {"doctype": SETTINGS, "field": f}):
			continue
		frappe.db.set_single_value(SETTINGS, f, df.default)
	frappe.clear_document_cache(SETTINGS, SETTINGS)
