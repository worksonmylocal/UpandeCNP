# Copyright (c) 2026, Upande and contributors
# For license information, please see license.txt

"""A fertigation programme: what a fertigated crop is fed and watered, week by week or stage by stage (EC, pH,
irrigation dry / wet, base feeding, foliar, drench / spray, pre-harvest interval).

It is for a Production Section, optionally narrowed to one Production Variety and / or one Farm. The most
specific active programme wins (see programme_for), so a section-wide programme can carry most varieties and a
variety or a farm that is fed differently gets its own.
"""

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt


class FertigationProgramme(Document):
	def validate(self):
		self.title = " · ".join(x for x in (self.variety or self.section, self.farm) if x)
		self.validate_unique()
		self.validate_rows()

	def validate_unique(self):
		if not self.is_active:
			return
		other = frappe.db.get_value("Fertigation Programme", {
			"name": ("!=", self.name or ""), "is_active": 1, "section": self.section,
			"variety": self.variety or ("is", "not set"), "farm": self.farm or ("is", "not set")})
		if other:
			frappe.throw(_("{0} is already the active fertigation programme for {1}. Make that one inactive first.")
				.format(other, self.title), frappe.DuplicateEntryError)

	def validate_rows(self):
		"""Weeks run forwards; EC and pH are sane."""
		for i, r in enumerate(self.get("rows") or [], 1):
			if r.week_to and cint(r.week_to) < cint(r.week_from):
				frappe.throw(_("Row {0}: week to is before week from.").format(i))
			if flt(r.ph) and not 0 < flt(r.ph) <= 14:
				frappe.throw(_("Row {0}: pH must be between 0 and 14.").format(i))
			if flt(r.ec) < 0 or flt(r.ec) > 20:
				frappe.throw(_("Row {0}: EC must be between 0 and 20.").format(i))


ROW_FIELDS = ("cycle", "week_from", "week_to", "stage", "ec", "ph", "irrigation_dry", "irrigation_wet", "irrigation_unit",
	"base_feeding", "foliar", "drench_spray", "pre_harvest_interval_days")


def programme_for(section, variety=None, farm=None):
	"""The active programme that applies: variety and farm, then variety, then section and farm, then section."""
	if not section:
		return None
	tried = []
	for v, f in ((variety or None, farm or None), (variety or None, None), (None, farm or None), (None, None)):
		if (v, f) in tried:
			continue
		tried.append((v, f))
		name = frappe.db.get_value("Fertigation Programme", {
			"is_active": 1, "section": section,
			"variety": v or ("is", "not set"), "farm": f or ("is", "not set")})
		if name:
			return name
	return None
