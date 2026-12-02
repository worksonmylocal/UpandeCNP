frappe.ui.form.on("Chemical Compound", {
	refresh(frm) {
		if (frm.is_new()) return;
		frm.add_custom_button(__("Look up on PubChem"), () => {
			frappe.call({
				method: "upandecnp.upandecnp.chemistry.lookup_compound",
				args: { query: frm.doc.pubchem_cid || frm.doc.compound_name, refresh: 1 },
				freeze: true,
				callback: (r) => {
					if (r.message && r.message.error) frappe.msgprint(r.message.error);
					else frm.reload_doc();
				},
			});
		});
		frm.add_custom_button(__("See in 3D"), () => {
			window.open(`/nutrition_app#/chemistry?compound=${encodeURIComponent(frm.doc.name)}`, "_blank");
		});
	},
});
