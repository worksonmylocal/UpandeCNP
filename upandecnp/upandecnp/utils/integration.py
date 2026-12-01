"""
Integration between Crop Nutrition Planning and ERPNext core modules.
Handles Material Request generation and stock netting.
"""

import frappe
from frappe.utils import flt, today, getdate
from frappe.query_builder.functions import Sum
from upandecnp.upandecnp import production

MONTHS = ["January", "February", "March", "April", "May", "June",
          "July", "August", "September", "October", "November", "December"]


def get_grouped_sum(doctype, sum_field, group_field, filters=None):
    """Sum `sum_field` grouped by `group_field`, respecting `filters` (same
    shape as frappe.get_all's filters dict) - returns {group_value: total}.
    Replaces the "sum(x) as x" string-in-fields pattern: newer Frappe
    versions reject raw SQL function strings in a get_all fields list
    outright, so aggregates have to go through the query builder instead."""
    table = frappe.qb.DocType(doctype)
    query = (
        frappe.qb.from_(table)
        .select(table[group_field], Sum(table[sum_field]).as_(sum_field))
        .groupby(table[group_field])
    )
    for field, value in (filters or {}).items():
        column = table[field]
        if isinstance(value, (list, tuple)) and len(value) == 2 and value[0] == "in":
            query = query.where(column.isin(value[1]))
        else:
            query = query.where(column == value)
    return {row[group_field]: flt(row[sum_field]) for row in query.run(as_dict=True)}


def get_stock_qty(item_code, warehouse=None):
    filters = {"item_code": item_code}
    if warehouse:
        filters["warehouse"] = warehouse
    return flt(frappe.db.get_value("Bin", filters, "actual_qty"))


def month_to_date(month_name):
    """Return the next occurrence of the 1st of the given month as a date string."""
    today_date = getdate(today())
    if month_name not in MONTHS:
        return today()
    month_idx = MONTHS.index(month_name) + 1
    year = today_date.year if month_idx >= today_date.month else today_date.year + 1
    return f"{year}-{month_idx:02d}-01"


def get_farm_warehouse(farm):
    return production.farm_warehouse(farm)


def get_farm_company(farm):
    """A farm's nutrition settings carry no company - the warehouse is the only
    reliable source, same pattern used everywhere else in the app (see
    utils/farm_scope.py's set_company_from_farm)."""
    warehouse = get_farm_warehouse(farm)
    return frappe.db.get_value("Warehouse", warehouse, "company") if warehouse else None


def get_business_unit_for_farm(farm_doc):
    """Business Unit isn't linked to Farm in the schema - match on the farm
    name appearing in the business unit label, scoped to the same company.
    Returns None (left for the approver to fill in) when nothing matches
    rather than guessing. None too on a site whose Business Unit has no such
    label (or no Business Unit at all)."""
    if not farm_doc or not frappe.db.has_column("Business Unit", "business_unit"):
        return None
    return frappe.db.get_value(
        "Business Unit",
        {"company": get_farm_company(farm_doc.name), "business_unit": ["like", f"%{farm_doc.name}%"]},
        "name",
    )


def create_material_issue_request(block_fertilizer_plan, quantity, employee=None):
    """
    Create a Material Request (type Material Issue) for fertilizer pulled from
    a farm's store, in the same shape used for every other store-issue category
    on this site (Fuel Issuing, Chemical Issuing, etc.) - so it goes through the
    same farm-manager approval workflow instead of a bespoke one.
    """
    plan = frappe.get_doc("Block Fertilizer Plan", block_fertilizer_plan)
    farm_doc = frappe._dict(production.farm_settings(plan.farm), name=plan.farm)

    if not farm_doc.warehouse:
        frappe.throw(
            f"Farm {farm_doc.name} has no Fertilizer Store warehouse configured "
            f"(Crop Nutrition Planning Settings > Farms) - set it before issuing fertilizer from store."
        )

    item_name = frappe.db.get_value("Item", plan.fertilizer_product, "item_name") or plan.fertilizer_product
    cost_center = frappe.db.get_value("Production Unit", plan.block, "cost_center") if plan.block else None

    mr = frappe.get_doc({
        "doctype": "Material Request",
        "material_request_type": "Material Issue",
        "title": f"Material Issue Request for {item_name}",
        "transaction_date": today(),
        "schedule_date": today(),
        "company": get_farm_company(farm_doc.name),
        "set_warehouse": farm_doc.warehouse,
        "custom_farm": farm_doc.name,
        "custom_business_unit": get_business_unit_for_farm(farm_doc),
        "custom_cost_center": cost_center,
        "custom_request_type": "Fertiliser Issuing",
        "custom_fertilizer_programme": plan.fertilizer_programme,
        "custom_block_fertilizer_plan": plan.name,
        "items": [{
            "item_code": plan.fertilizer_product,
            "qty": flt(quantity),
            "uom": "Kg",
            "warehouse": farm_doc.warehouse,
            "schedule_date": today(),
            # Purpose, requesting employee and cost center all live on the
            # item row on this site, not the parent. Purpose is the standard
            # category the stores team sorts by; the block's own cost center
            # is what carries the charge, so block 1's fertilizer lands on
            # block 1's cost center.
            "custom_purpose": "Fertilizer Application",
            "cost_center": cost_center,
            "employee": employee,
            "employee_name": frappe.db.get_value("Employee", employee, "employee_name") if employee else None,
        }],
    })
    mr.insert(ignore_permissions=True)
    advance_to_approval(mr)
    return mr


def advance_to_approval(mr):
    """Move a freshly-inserted Material Request out of Draft into the farm's
    real approval queue, using whichever Material Request Workflow the site
    has active (named "Item Requisition" on some, "Requisition Workflow" on
    others) - the same one the desk approval screens already use for every
    other store-issue category on this site - otherwise it silently
    sits in Draft forever and the field app has no way to show real
    approval progress. The workflow's own transitions are gated by roles
    (Stock User) that field-app supervisors don't hold, so this writes the
    state directly instead of going through frappe.model.workflow.apply_workflow
    - the same "bypass the gate, rely on upandecnp's own scoping" pattern
    used by every other write in this app."""
    from frappe.model.workflow import get_workflow_name, is_transition_condition_satisfied

    workflow_name = get_workflow_name(mr.doctype)
    if not workflow_name:
        return
    workflow = frappe.get_cached_doc("Workflow", workflow_name)
    current_state = mr.get(workflow.workflow_state_field) or workflow.states[0].state

    for transition in workflow.transitions:
        if transition.state != current_state:
            continue
        if "submit" not in (transition.action or "").lower():
            continue
        if is_transition_condition_satisfied(transition, mr):
            frappe.db.set_value(mr.doctype, mr.name, workflow.workflow_state_field, transition.next_state)
            return


def categorize_request_status(state):
    """Collapse a Material Request workflow state into the buckets the field
    app shows, mirroring the real journey a request travels:

        Draft -> Pending Approval -> Approved -> Issued
                                   -> Rejected / Cancelled

    Two different workflows are in play across the sites this app runs on and
    their state names have nothing in common, so match against both:

      farm-specific  "Farm Manager to Approve", "Request Approved by <Farm>
                      Farm Manager", "Rejected by <Farm> Farm Manager"
      generic        "Draft", "Pending Verification", "Verified", "Pending
                      Approval", "Approved", "Rejected", "Cancelled",
                      "Submitted"

    "Issued" is not a workflow state on either - the workflow stops at
    Approved and the stores step shows up on the request itself - so it is
    determined separately by the caller (see get_store_requests).

    Any mid-chain approval state collapses to "Pending Approval": the
    supervisor only needs to know it is not theirs to act on yet."""
    if not state:
        return "Pending Approval"

    s = state.strip().lower()
    if s.startswith("cancel"):
        return "Cancelled"
    if s.startswith("reject"):
        return "Rejected"
    # "Approved", "Approved by <Farm> Farm Manager", "Request Approved by ..."
    # and "Submitted" (a final, docstatus-1 state on some of the workflow's
    # other paths). Deliberately not "Pending Approval" or "... to Approve",
    # which are still waiting on somebody.
    if s.startswith("approved") or s.startswith("request approved") or s == "submitted":
        return "Approved"
    if s == "draft":
        # Should not normally happen - the app advances a new request out of
        # Draft immediately - so surface it rather than hiding it as pending.
        return "Draft"
    return "Pending Approval"


def mark_plan_issued_from_stock_entry(doc, method=None):
    """Stock Entry on_submit hook. When a storekeeper issues stock against a
    Material Request that the field app created (custom_block_fertilizer_plan
    set), and that request has now been fully issued, flip the linked Block
    Fertilizer Plan to Issued - this is the missing link that used to exist
    only for the old Fertilizer Store Request doctype (its issue_stock()
    method set this directly) but was never carried over when store requests
    moved to the standard Material Request + Item Requisition workflow.
    Without this, a fully-approved-and-issued request would never show up as
    ready in the field app's Record Application flow.

    Stock Entry is the busiest DocType on the site, so a bug here must never
    abort someone else's stock transaction - log and move on. The query
    below also depends on custom_block_fertilizer_plan, a CNP Custom Field
    on a core DocType: if that field were ever removed, this would otherwise
    take every Stock Entry referencing a Material Request down with it.
    """
    try:
        _mark_plan_issued_from_stock_entry(doc)
    except Exception:
        frappe.log_error(
            title="mark_plan_issued_from_stock_entry failed",
            message=f"Stock Entry {doc.name}\n{frappe.get_traceback()}",
        )


def _mark_plan_issued_from_stock_entry(doc):
    mr_names = {item.material_request for item in doc.items if item.material_request}
    if not mr_names:
        return

    requests = frappe.get_all(
        "Material Request",
        filters={"name": ["in", list(mr_names)], "custom_block_fertilizer_plan": ["is", "set"]},
        fields=["name", "custom_block_fertilizer_plan"],
    )
    for mr in requests:
        # Stock Entry's own on_submit may run update_completed_qty() before
        # or after this hook depending on hook ordering - read per_ordered
        # fresh from the DB rather than trusting any in-memory value.
        per_ordered = flt(frappe.db.get_value("Material Request", mr.name, "per_ordered"))
        if per_ordered >= 100:
            frappe.db.set_value("Block Fertilizer Plan", mr.custom_block_fertilizer_plan, "status", "Issued")


def calculate_shortfalls_by_block(programme):
    """
    Aggregate programme requirement per product, net off live stock, and
    apportion whatever is short back to the blocks that asked for it.

    The farm draws from one shared store, so when it can only cover part of
    a product's total demand, every block is short in the same proportion
    as its own share of that demand - not an arbitrary pick of whichever
    block's lines happen to come first. Each block has its own cost
    center, so the resulting purchase has to be split and charged that way
    rather than lumped into one farm-wide request with nowhere correct to
    post it.

    Returns {block: {product: {"shortfall_kg", "first_month"}}}.
    """
    warehouse = get_farm_warehouse(programme.farm)

    demand = {}
    for line in programme.get("programme_lines", []):
        product = line.fertilizer_product
        d = demand.setdefault(product, {"blocks": {}, "total_kg": 0, "first_month": line.application_month})
        d["blocks"][line.block] = d["blocks"].get(line.block, 0) + flt(line.total_kg)
        d["total_kg"] += flt(line.total_kg)

    stock_by_product = {}
    if demand:
        bin_filters = {"item_code": ["in", list(demand.keys())]}
        if warehouse:
            bin_filters["warehouse"] = warehouse
        stock_by_product = get_grouped_sum("Bin", "actual_qty", "item_code", bin_filters)

    by_block = {}
    for product, d in demand.items():
        shortfall = d["total_kg"] - stock_by_product.get(product, 0)
        if shortfall <= 0:
            continue
        ratio = shortfall / d["total_kg"]
        for block, block_kg in d["blocks"].items():
            share = round(block_kg * ratio, 2)
            if share <= 0:
                continue
            by_block.setdefault(block, {})[product] = {
                "shortfall_kg": share,
                "first_month": d["first_month"],
            }
    return by_block


def create_material_requests_for_programme(programme_name):
    """
    Called when a Fertilizer Programme is submitted.
    Creates one Material Request (Purchase) per block that is short on any
    product, each charged to that block's own cost center.
    """
    programme = frappe.get_doc("Fertilizer Programme", programme_name)
    by_block = calculate_shortfalls_by_block(programme)

    if not by_block:
        frappe.msgprint("Stock is sufficient — no Material Request needed.", alert=True)
        return []

    warehouse = get_farm_warehouse(programme.farm)
    farm_doc = frappe._dict(production.farm_settings(programme.farm), name=programme.farm) if programme.farm else None
    company = get_farm_company(farm_doc.name) if farm_doc else None
    business_unit = get_business_unit_for_farm(farm_doc) if farm_doc else None

    created = []
    for block, products in by_block.items():
        cost_center = frappe.db.get_value("Production Unit", block, "cost_center") if block else None
        items = [{
            "item_code": product,
            "qty": data["shortfall_kg"],
            "uom": "Kg",
            "schedule_date": month_to_date(data["first_month"]),
            "warehouse": warehouse,
            "cost_center": cost_center,
            "custom_purpose": f"Fertilizer shortfall purchase for {block} ({programme_name})",
        } for product, data in products.items()]

        mr = frappe.get_doc({
            "doctype": "Material Request",
            "material_request_type": "Purchase",
            "transaction_date": today(),
            "schedule_date": min(i["schedule_date"] for i in items),
            "company": company,
            "custom_farm": farm_doc.name if farm_doc else None,
            "custom_business_unit": business_unit,
            # sites that ask for the cost centre on the request itself (a mandatory custom field) get the block's
            "custom_cost_center": cost_center,
            "custom_request_type": "Fertiliser Issuing",
            "custom_fertilizer_programme": programme_name,
            "items": items,
        })
        mr.insert(ignore_permissions=True)
        created.append(mr.name)

    frappe.msgprint(
        f"{len(created)} Material Request(s) created across blocks for shortfall products.",
        alert=True,
    )
    return created

def is_fertilizer(item_code):
    """Check whether an item is a fertilizer (by item group)."""
    group = frappe.db.get_value("Item", item_code, "item_group")
    return group in ("Fertilizer", "Crop Inputs", "Agrochemicals")


def update_budget_on_receipt(doc, method=None):
    """
    Hook: called when a Purchase Receipt is submitted.
    Resolves each receiving warehouse back to its own Farm, then updates the
    actuals on that farm's most recent submitted Fertilizer Budget - a
    receipt for one farm's warehouse must never update another farm's
    budget, including when a single receipt spans more than one farm's
    stores.

    This runs inside the core submit transaction with no on_submit ordering
    guarantee relative to anything else on the Purchase Receipt, so a bug
    here must never be allowed to abort a receipt for every company on the
    site over a reporting side-effect - log and move on, same as any other
    best-effort hook on a shared core DocType.
    """
    try:
        _update_budget_on_receipt(doc)
    except Exception:
        frappe.log_error(
            title="update_budget_on_receipt failed",
            message=f"Purchase Receipt {doc.name}\n{frappe.get_traceback()}",
        )


def _update_budget_on_receipt(doc):
    fertilizer_items = [item for item in doc.get("items", []) if is_fertilizer(item.item_code)]
    if not fertilizer_items:
        return

    warehouses = {item.warehouse for item in fertilizer_items if item.warehouse}
    if not warehouses:
        return

    # One row per farm whose warehouse appears on this receipt - not one
    # farm for the whole receipt. A receipt with lines in two farms' stores
    # must update each farm's own budget with only its own lines.
    farm_by_warehouse = {f.warehouse: f.name for f in production.active_farms() if f.warehouse in warehouses}

    items_by_farm = {}
    for item in fertilizer_items:
        farm = farm_by_warehouse.get(item.warehouse)
        if farm:
            items_by_farm.setdefault(farm, []).append(item)

    for farm, items in items_by_farm.items():
        budgets = frappe.get_all(
            "Fertilizer Budget",
            filters={"docstatus": 1, "farm": farm},
            fields=["name"],
            order_by="creation desc",
            limit=1,
        )
        if not budgets:
            continue

        budget = frappe.get_doc("Fertilizer Budget", budgets[0].name)
        for item in items:
            budget.update_actuals_from_receipt(
                item_code=item.item_code,
                received_qty=flt(item.qty),
                received_rate=flt(item.rate),
            )

        frappe.msgprint(
            f"Fertilizer Budget {budget.name} updated with received quantities.",
            alert=True,
        )