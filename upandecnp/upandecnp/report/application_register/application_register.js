frappe.query_reports["Application Register"] = {
    filters: [
        {
            fieldname: "farm",
            label: "Farm",
            fieldtype: "Link",
            options: "Farm"
        },
        {
            fieldname: "from_date",
            label: "From Date",
            fieldtype: "Date"
        },
        {
            fieldname: "to_date",
            label: "To Date",
            fieldtype: "Date"
        },
        {
            fieldname: "block",
            label: "Block",
            fieldtype: "Link",
            options: "Production Unit"
        },
        {
            fieldname: "fertilizer_product",
            label: "Fertilizer Product",
            fieldtype: "Link",
            options: "Item"
        },
        {
            fieldname: "operator",
            label: "Operator",
            fieldtype: "Link",
            options: "Employee"
        }
    ]
};