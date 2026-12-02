import frappe


def after_install():
    ensure_section_flag()
    create_roles()
    create_material_request_custom_field()
    create_correction_support()
    create_employee_custom_fields()
    create_item_compound_field()
    frappe.db.commit()
    print("UpandeCNP: post-install setup complete.")


def create_roles():
    """Create the module's roles if missing.

    Access is split in two, because the two questions are different:

      "CNP Agronomist"    - may use the module at all. This is the role the
                            doctypes actually grant permissions to, so it is
                            what puts the workspace in someone's sidebar.
      "CNP Farm Manager"  - the same idea for the approval chain. A programme
                            is approved by "Farm Manager <Farm>", but that role
                            family is open-ended, so no doctype can grant it
                            permissions. Without a grant the approver cannot
                            open the document and the workflow action is
                            unreachable - so a farm manager who approves CNP
                            programmes holds this for access and their
                            "Farm Manager <Farm>" role for scope.
    The review step between agronomist and farm manager is held by an
    existing role (see approval.py) rather than one shipped here, because the
    consultant has no account yet and a role nobody holds reads like access
    somebody forgot to grant.
      "<Farm> Agronomist" - restricts whoever holds it to that farm's rows
                            (see utils/farm_permissions.py).

    They are separate because the per-farm roles are open-ended - one per
    farm, added as farms are onboarded - and a doctype's permission list
    cannot name a role that does not exist yet. So a farm agronomist holds
    both: "CNP Agronomist" to get in, "<Farm> Agronomist" to be scoped.
    Onboarding a new farm still needs no code change, only a matching Role.
    """
    # The per-farm "<Farm> Agronomist" roles are made from the settings' Farms table
    # (Crop Nutrition Planning Settings.on_update), never named here.
    roles = ["Field Worker", "Storekeeper", "CNP Agronomist", "CNP Farm Manager"]
    for role_name in roles:
        if not frappe.db.exists("Role", role_name):
            frappe.get_doc({
                "doctype": "Role",
                "role_name": role_name,
                "desk_access": 1,
            }).insert(ignore_permissions=True)
            print(f"UpandeCNP: created role {role_name}")


def create_material_request_custom_field():
    """Add the programme link field to Material Request for traceability, and the farm a request is for
    (every store request is scoped by it; some sites already carry one, which is then used as it is)."""
    if not frappe.db.has_column("Material Request", "custom_farm") and not frappe.db.exists("Custom Field", "Material Request-custom_farm"):
        frappe.get_doc({
            "doctype": "Custom Field", "dt": "Material Request", "fieldname": "custom_farm", "label": "Farm",
            "fieldtype": "Link", "options": "Farm", "insert_after": "material_request_type", "in_standard_filter": 1,
        }).insert(ignore_permissions=True)
        print("UpandeCNP: created Material Request custom_farm field")
    fieldname = "custom_fertilizer_programme"
    if not frappe.db.exists("Custom Field", f"Material Request-{fieldname}"):
        frappe.get_doc({
            "doctype": "Custom Field",
            "dt": "Material Request",
            "fieldname": fieldname,
            "label": "Fertilizer Programme",
            "fieldtype": "Link",
            "options": "Fertilizer Programme",
            "insert_after": "material_request_type",
            "read_only": 1,
        }).insert(ignore_permissions=True)
        print("UpandeCNP: created Material Request custom field")

    block_plan_fieldname = "custom_block_fertilizer_plan"
    if not frappe.db.exists("Custom Field", f"Material Request-{block_plan_fieldname}"):
        frappe.get_doc({
            "doctype": "Custom Field",
            "dt": "Material Request",
            "fieldname": block_plan_fieldname,
            "label": "Block Fertilizer Plan",
            "fieldtype": "Link",
            "options": "Block Fertilizer Plan",
            "insert_after": "custom_fertilizer_programme",
            "read_only": 1,
        }).insert(ignore_permissions=True)
        print("UpandeCNP: created Material Request custom_block_fertilizer_plan field")


def create_correction_support():
    """What approved corrections need on the records they replace: a "corrected"
    tag and a link back to the request, on Material Request (Fertilizer
    Application carries its own fields), and the role that may decide them."""
    for fieldname, spec in {
        "custom_corrected": {"label": "Corrected", "fieldtype": "Check", "insert_after": "custom_block_fertilizer_plan",
                             "read_only": 1, "description": "Replaced an earlier request after an approved correction."},
        "custom_corrected_from": {"label": "Corrected From", "fieldtype": "Link", "options": "Material Request",
                                  "insert_after": "custom_corrected", "read_only": 1},
        "custom_correction_request": {"label": "Correction Request", "fieldtype": "Link",
                                      "options": "Correction Request", "insert_after": "custom_corrected_from",
                                      "read_only": 1},
    }.items():
        if not frappe.db.exists("Custom Field", f"Material Request-{fieldname}"):
            frappe.get_doc({"doctype": "Custom Field", "dt": "Material Request", "fieldname": fieldname,
                            **spec}).insert(ignore_permissions=True)
    if not frappe.db.exists("Role", "CNP Correction Approver"):
        frappe.get_doc({"doctype": "Role", "role_name": "CNP Correction Approver",
                        "desk_access": 1}).insert(ignore_permissions=True)


def create_employee_custom_fields():
    """Add upandecnp's own field-team fields to Employee. Deliberately kept
    separate from the HR reports_to field - custom_field_supervisor is
    "who manages this person for field-application purposes", set/cleared
    by supervisors themselves through the field app, and must never be
    confused with the real org-chart reporting line."""
    fieldname = "custom_field_supervisor"
    if not frappe.db.exists("Custom Field", f"Employee-{fieldname}"):
        frappe.get_doc({
            "doctype": "Custom Field",
            "dt": "Employee",
            "fieldname": fieldname,
            "label": "Field Supervisor (UpandeCNP)",
            "fieldtype": "Link",
            "options": "Employee",
            "insert_after": "reports_to",
            "description": "Who manages this employee for fertilizer field-application purposes - set via the field app's Manage Team, separate from the HR reporting line above.",
        }).insert(ignore_permissions=True)
        print("UpandeCNP: created Employee custom_field_supervisor field")

    block_fieldname = "custom_assigned_block"
    if not frappe.db.exists("Custom Field", f"Employee-{block_fieldname}"):
        frappe.get_doc({
            "doctype": "Custom Field",
            "dt": "Employee",
            "fieldname": block_fieldname,
            "label": "Assigned Block (UpandeCNP)",
            "fieldtype": "Link",
            "options": "Production Unit",
            "insert_after": "custom_field_supervisor",
        }).insert(ignore_permissions=True)
        print("UpandeCNP: created Employee custom_assigned_block field")


def ensure_section_flag():
    """The switch that puts Crop Nutrition in production's sidebar for a section: a Check on Production
    Section, added by this app (production knows nothing about it - see hooks.production_nav). Idempotent;
    runs on install and on every migrate."""
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    if not frappe.db.exists("DocType", "Production Section"):
        return
    if frappe.db.exists("Custom Field", "Production Section-uses_crop_nutrition"):
        return
    create_custom_fields({"Production Section": [{
        "fieldname": "uses_crop_nutrition", "fieldtype": "Check", "label": "Uses crop nutrition",
        "insert_after": "enabled", "default": "0",
        "description": "Shows Crop Nutrition (UpandeCNP) in this section's sidebar: programmes, plans, applications and leaf analysis.",
    }]}, ignore_validate=True)


def create_item_compound_field():
    """An Item used as fertiliser can carry its own composition (the same rows a Fertilizer Product has), so the
    mix lab can work with a stock item directly. Idempotent; runs on install and on every migrate."""
    from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
    if not frappe.db.exists("DocType", "Fertilizer Product Compound"):
        return
    if frappe.db.exists("Custom Field", "Item-custom_fertiliser_compounds"):
        return
    create_custom_fields({"Item": [
        {"fieldname": "custom_fertiliser_chemistry", "fieldtype": "Section Break", "label": "Fertiliser chemistry",
         "collapsible": 1, "insert_after": "description"},
        {"fieldname": "custom_fertiliser_compounds", "fieldtype": "Table", "label": "Compounds",
         "options": "Fertilizer Product Compound", "insert_after": "custom_fertiliser_chemistry",
         "description": "For an item used as fertiliser: what it is made of, by weight. Crop Nutrition's mix lab uses it to work out the ions a tank releases."},
    ]}, ignore_validate=True)
