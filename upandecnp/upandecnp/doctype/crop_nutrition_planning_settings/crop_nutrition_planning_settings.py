# Copyright (c) 2026, Upande and contributors
# For license information, please see license.txt

import frappe
from frappe import _
from frappe.utils import cint
from frappe.model.document import Document


class CropNutritionPlanningSettings(Document):
	def validate(self):
		seen = set()
		for r in self.get("farms") or []:
			if r.farm in seen:
				frappe.throw(f"{r.farm} is listed twice under Farms.")
			seen.add(r.farm)
		if self.get("labour_round_week") not in (None, "") and not 1 <= cint(self.labour_round_week) <= 4:
			frappe.throw(_("Week of the month must be 1 to 4."))
		if self.get("labour_person_days") == "Keep decimals":
			from upandecnp.upandecnp.labour import decimals_note

			note = decimals_note()
			if note:
				frappe.throw(note)

	def on_update(self):
		# a farm's agronomists are scoped by a "<Farm> Agronomist" role (utils/farm_permissions.py): make it
		# when the farm is added here, so onboarding a farm is one row, never a code change
		for r in self.get("farms") or []:
			role = f"{r.farm} Agronomist"
			if r.farm and not frappe.db.exists("Role", role):
				frappe.get_doc({"doctype": "Role", "role_name": role, "desk_access": 1}).insert(ignore_permissions=True)
		frappe.flags.pop("cnp_farm_rows", None)
