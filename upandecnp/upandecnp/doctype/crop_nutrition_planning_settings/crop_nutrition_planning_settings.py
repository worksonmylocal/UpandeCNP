# Copyright (c) 2026, Upande and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document


class CropNutritionPlanningSettings(Document):
	def validate(self):
		seen = set()
		for r in self.get("farms") or []:
			if r.farm in seen:
				frappe.throw(f"{r.farm} is listed twice under Farms.")
			seen.add(r.farm)

	def on_update(self):
		# a farm's agronomists are scoped by a "<Farm> Agronomist" role (utils/farm_permissions.py): make it
		# when the farm is added here, so onboarding a farm is one row, never a code change
		for r in self.get("farms") or []:
			role = f"{r.farm} Agronomist"
			if r.farm and not frappe.db.exists("Role", role):
				frappe.get_doc({"doctype": "Role", "role_name": role, "desk_access": 1}).insert(ignore_permissions=True)
		frappe.flags.pop("cnp_farm_rows", None)
