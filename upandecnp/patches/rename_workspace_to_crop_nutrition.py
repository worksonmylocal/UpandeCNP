"""The workspace is "Crop Nutrition", named like its sidebar and desk icon (as SCP's are), so the desk opens the
Crop Nutrition sidebar on it. The old "UpandeCNP" workspace shared its name with the module, and the desk showed
the module's generated sidebar (doctype links) there instead."""

import frappe


def execute():
	if frappe.db.exists("Workspace", "UpandeCNP"):
		frappe.delete_doc("Workspace", "UpandeCNP", ignore_permissions=True, force=True)
