import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import flt


class CompoundCompatibilityRule(Document):
	def validate(self):
		if self.ion_b and self.ion_b == self.ion_a:
			frappe.throw(_("Ion A and ion B are the same."))
		if not self.ion_b and not (self.ph_above or self.ph_below):
			frappe.throw(_("A rule about one ion needs a pH condition (only above or only below a pH)."))
		for f in ("ph_above", "ph_below"):
			if self.get(f) and not 0 < flt(self.get(f)) < 14:
				frappe.throw(_("{0} must be a pH between 0 and 14.").format(self.meta.get_label(f)))
		if self.ph_above and self.ph_below and flt(self.ph_above) >= flt(self.ph_below):
			frappe.throw(_("Only above pH must be lower than only below pH."))
