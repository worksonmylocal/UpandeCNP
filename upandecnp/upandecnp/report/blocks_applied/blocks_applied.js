frappe.query_reports["Blocks Applied"] = {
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
            fieldname: "supervisor",
            label: "Supervisor",
            fieldtype: "Link",
            options: "Employee"
        },
        {
            fieldname: "only_partial",
            label: "Only Partial Applications",
            fieldtype: "Check"
        }
    ]
};