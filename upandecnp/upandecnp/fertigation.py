"""Crop nutrition's answer to production's `production_protocol_feeding` hook: the fertigation programme that
applies to a protocol's section, variety and farm, shown read-only on the protocol and edited in this app."""

import frappe

from upandecnp.upandecnp.doctype.fertigation_programme.fertigation_programme import ROW_FIELDS, programme_for


def protocol_feeding(section=None, variety=None, farm=None):
	name = programme_for(section, variety, farm)
	if not name:
		return None
	doc = frappe.get_doc("Fertigation Programme", name)
	return {
		"rows": [{k: r.get(k) for k in ROW_FIELDS} for r in doc.get("rows") or []],
		"source": {"label": doc.title or name, "url": f"/nutrition_app#/fertigation?open=Fertigation%20Programme/{name}"},
	}
