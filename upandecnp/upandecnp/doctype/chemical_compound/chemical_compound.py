import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt


class ChemicalCompound(Document):
	def validate(self):
		if self.molar_mass is not None and flt(self.molar_mass) < 0:
			frappe.throw(_("Molar mass cannot be negative."))
		seen = set()
		for row in self.ions:
			if flt(row.moles_per_mole) <= 0:
				frappe.throw(_("Row {0}: give how many moles of {1} one mole releases.").format(row.idx, row.ion))
			if row.ion in seen:
				frappe.throw(_("Row {0}: {1} is listed twice.").format(row.idx, row.ion))
			seen.add(row.ion)
			if not row.charge:
				row.charge = frappe.db.get_value("Chemical Compound", row.ion, "charge") or 0
