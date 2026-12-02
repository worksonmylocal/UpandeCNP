app_name = "upandecnp"
app_title = "UpandeCNP"
app_publisher = "Upande"
app_description = "Upande Crop Nutrition Planning Module"
app_email = "steve@upande.com"
app_license = "mit"

# Apps
# ------------------

# A lego piece for production: it reads production's farms, units, sections and varieties, and production
# links to it when it is installed (upande_production.api.production.get_bootstrap).
required_apps = ["upande_production"]

# Crop Nutrition's entries in production's sidebar (read by upande_production.api.production.plugin_nav from
# installed apps only). Shown on sections with "Uses crop nutrition" on, to users who can read the doctype.
# Pages built in the app (/nutrition_app) open there; the rest open their desk pages until they are built.
# CNP's records open in production's record modal (upande_production.api.record), which the app reuses.
production_record_doctypes = [
    "Fertilizer Programme", "Block Fertilizer Plan", "Fertilizer Application", "Fertilizer Store Request",
    "Correction Request", "Fertilizer Budget", "Leaf Analysis", "Leaf Analysis Norm", "Nutrition Calendar",
    "Nutrition Profile", "Fertilizer Product", "Crop Nutrition Planning Settings", "Fertigation Programme",
    "Crop Nutrition Labour Need", "Chemical Compound", "Compound Compatibility Rule",
]

_NAV = dict(group="Crop Nutrition", section_flag="uses_crop_nutrition")
# The protocol's feeding is ours: production shows it on the protocol, read-only, through this hook.
production_protocol_feeding = "upandecnp.upandecnp.fertigation.protocol_feeding"
# What crop nutrition recorded on a block (applications, leaf analyses, plans due), shown on the block in
# production's app (upande_production.production.logic.plugins.unit_activity). See docs/production-contract.md.
production_unit_activity = "upandecnp.upandecnp.contract.unit_activity"

production_nav = [
    dict(_NAV, label="Overview", icon="chart", url="/nutrition_app#/overview", doctype="Fertilizer Programme"),
    dict(_NAV, label="Programmes", icon="sprout", url="/nutrition_app#/programmes", doctype="Fertilizer Programme"),
    dict(_NAV, label="Block plans", icon="calendar", url="/nutrition_app#/plans", doctype="Block Fertilizer Plan"),
    dict(_NAV, label="Applications", icon="clipboard", url="/nutrition_app#/applications", doctype="Fertilizer Application"),
    dict(_NAV, label="Leaf analysis", icon="leaf", url="/nutrition_app#/leaf", doctype="Leaf Analysis"),
    dict(_NAV, label="Nutrition profiles", icon="flask", url="/nutrition_app#/profiles", doctype="Nutrition Profile"),
    dict(_NAV, label="Nutrition calendar", icon="calendar", url="/nutrition_app#/calendars", doctype="Nutrition Calendar"),
    dict(_NAV, label="Fertigation", icon="droplets", url="/nutrition_app#/fertigation", doctype="Fertigation Programme"),
    dict(_NAV, label="Nutrition settings", icon="settings", url="/nutrition_app#/settings", doctype="Crop Nutrition Planning Settings"),
]

# Each item in the list will be shown as an app in the apps page
add_to_apps_screen = [
	{
		"name": "upandecnp",
		"logo": "/assets/upandecnp/images/cnp_logo.svg",
		"title": "Crop Nutrition",
		"route": "/app/crop-nutrition",
	}
]

# Includes in <head>
# ------------------

# include js, css files in header of desk.html
# app_include_css = "/assets/upandecnp/css/upandecnp.css"
# app_include_js = "/assets/upandecnp/js/upandecnp.js"

# include js, css files in header of web template
# web_include_css = "/assets/upandecnp/css/upandecnp.css"
# web_include_js = "/assets/upandecnp/js/upandecnp.js"

# include custom scss in every website theme (without file extension ".scss")
# website_theme_scss = "upandecnp/public/scss/website"

# include js, css files in header of web form
# webform_include_js = {"doctype": "public/js/doctype.js"}
# webform_include_css = {"doctype": "public/css/doctype.css"}

# include js in page
# page_js = {"page" : "public/js/file.js"}

# include js in doctype views
# doctype_js = {"doctype" : "public/js/doctype.js"}
# doctype_list_js = {"doctype" : "public/js/doctype_list.js"}
# doctype_tree_js = {"doctype" : "public/js/doctype_tree.js"}
# doctype_calendar_js = {"doctype" : "public/js/doctype_calendar.js"}

# Svg Icons
# ------------------
# include app icons in desk
# app_include_icons = "upandecnp/public/icons.svg"

# Home Pages
# ----------

# application home page (will override Website Settings)
# home_page = "login"

# website user home page (by Role)
# role_home_page = {
# 	"Role": "home_page"
# }

# Generators
# ----------

# automatically create page for each record of this doctype
# website_generators = ["Web Page"]

# Jinja
# ----------

# add methods and filters to jinja environment
# jinja = {
# 	"methods": "upandecnp.utils.jinja_methods",
# 	"filters": "upandecnp.utils.jinja_filters"
# }

# Installation
# ------------

# before_install = "upandecnp.install.before_install"
# after_install = "upandecnp.install.after_install"
after_install = "upandecnp.upandecnp.install.after_install"
# Uninstallation
# ------------

before_uninstall = "upandecnp.uninstall.before_uninstall"
# after_uninstall = "upandecnp.uninstall.after_uninstall"

# Integration Setup
# ------------------
# To set up dependencies/integrations with other apps
# Name of the app being installed is passed as an argument

# before_app_install = "upandecnp.utils.before_app_install"
# after_app_install = "upandecnp.utils.after_app_install"

# Integration Cleanup
# -------------------
# To clean up dependencies/integrations with other apps
# Name of the app being uninstalled is passed as an argument

# before_app_uninstall = "upandecnp.utils.before_app_uninstall"
# after_app_uninstall = "upandecnp.utils.after_app_uninstall"

# Desk Notifications
# ------------------
# See frappe.core.notifications.get_notification_config

# notification_config = "upandecnp.notifications.get_notification_config"

# Permissions
# -----------
# Permissions evaluated in scripted ways

# Farms, sections and blocks are production's (Farm, Production Unit) and are deliberately absent from
# both hooks below, as is Material Request.
#
# Those two are master data - the names, areas and tree counts of places - and
# other apps link to them: Bed and Warehouse Section in Upande Core (Bed alone
# holds 20,470 rows) and Seedling Request in Upande Propagation. A permission
# query condition applies to link lookups as well as list views, so scoping
# them meant anyone holding a CNP farm role had those other modules' pickers
# quietly narrowed - including api@upande.com, an integration account. That is
# the same fault as the Material Request one, one layer down.
#
# Nothing is lost by it. Every endpoint that serves blocks or sections scopes
# itself through resolve_farm_scope(), so the dashboards, the field app and the
# desk stay farm-scoped regardless; and the farm-specific work - programmes,
# plans, applications, budgets, requests, attendance - is still scoped below.
# What becomes visible is the existence of another farm's block names.
#
# Material Request is absent for its own reason:
# It is site-wide data - fuel, chemicals, spares, every department - and
# scoping it by CNP role meant a supervisor opening Material Request saw only
# the handful of rows this module created, not the requests they actually
# work with. CNP-only fertilizer requests are reached through their own
# filtered view on the workspace instead of by hiding everything else.
permission_query_conditions = {
    "Fertilizer Programme": "upandecnp.upandecnp.utils.farm_permissions.fertilizer_programme_query",
    "Block Fertilizer Plan": "upandecnp.upandecnp.utils.farm_permissions.block_fertilizer_plan_query",
    "Fertilizer Budget": "upandecnp.upandecnp.utils.farm_permissions.fertilizer_budget_query",
    "Fertilizer Application": "upandecnp.upandecnp.utils.farm_permissions.fertilizer_application_query",
    "Nutrition Calendar": "upandecnp.upandecnp.utils.farm_permissions.production_calendar_query",
    "Leaf Analysis": "upandecnp.upandecnp.utils.farm_permissions.leaf_analysis_query",
    "Fertilizer Store Request": "upandecnp.upandecnp.utils.farm_permissions.fertilizer_store_request_query",
}

has_permission = {
    "Fertilizer Programme": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Block Fertilizer Plan": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Fertilizer Budget": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Fertilizer Application": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Nutrition Calendar": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Leaf Analysis": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
    "Fertilizer Store Request": "upandecnp.upandecnp.utils.farm_permissions.has_farm_permission",
}

# DocType Class
# ---------------
# Override standard doctype classes

# override_doctype_class = {
# 	"ToDo": "custom_app.overrides.CustomToDo"
# }

# Document Events
# ---------------
# Hook on document methods and events

# doc_events = {
# 	"*": {
# 		"on_update": "method",
# 		"on_cancel": "method",
# 		"on_trash": "method"
# 	}
# }
doc_events = {
    "Purchase Receipt": {
        "on_submit": "upandecnp.upandecnp.utils.integration.update_budget_on_receipt"
    },
    "Stock Entry": {
        "on_submit": "upandecnp.upandecnp.utils.integration.mark_plan_issued_from_stock_entry"
    },
    "Fertilizer Application": {
        "validate": [
            "upandecnp.upandecnp.utils.farm_scope.set_farm_from_block",
            "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm",
        ]
    },
    "Block Fertilizer Plan": {
        "validate": [
            "upandecnp.upandecnp.utils.farm_scope.set_farm_from_block",
            "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm",
        ],
        # the labour the plan needs (upandecnp.upandecnp.labour), sent on to Work Management when installed
        "on_submit": "upandecnp.upandecnp.labour.on_plan_change",
        "on_cancel": "upandecnp.upandecnp.labour.on_plan_change",
    },
    "Fertigation Programme": {
        "on_update": "upandecnp.upandecnp.labour.on_fertigation_update",
    },
    "Fertilizer Budget": {
        "validate": [
            "upandecnp.upandecnp.utils.farm_scope.set_farm_from_programme",
            "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm",
        ]
    },
    "Fertilizer Programme": {
        "validate": "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm"
    },
    "Leaf Analysis": {
        "validate": "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm"
    },
    "Nutrition Calendar": {
        "validate": "upandecnp.upandecnp.utils.farm_scope.set_company_from_farm"
    },
}

# Runs on every `bench migrate`. No data is seeded here (or anywhere in code): farms, units and varieties
# are production's, and each site enters its own profiles, calendars and analyses.
after_migrate = [
    "upandecnp.upandecnp.install.ensure_section_flag",
    # the Material Request / Employee fields CNP writes, for sites that installed it before they were added
    "upandecnp.upandecnp.install.create_material_request_custom_field",
    "upandecnp.upandecnp.install.create_employee_custom_fields",
    # an Item used as fertiliser can list its compounds, like a Fertilizer Product
    "upandecnp.upandecnp.install.create_item_compound_field",
    # The approval chain has one transition per farm, so it is rebuilt rather
    # than frozen into a fixture - a farm added later gets its manager step
    # without a release.
    "upandecnp.upandecnp.utils.approval.build_workflow",
]

# Scheduled Tasks
# ---------------

# scheduler_events = {
# 	"all": [
# 		"upandecnp.tasks.all"
# 	],
# 	"daily": [
# 		"upandecnp.tasks.daily"
# 	],
# 	"hourly": [
# 		"upandecnp.tasks.hourly"
# 	],
# 	"weekly": [
# 		"upandecnp.tasks.weekly"
# 	],
# 	"monthly": [
# 		"upandecnp.tasks.monthly"
# 	],
# }
scheduler_events = {
    "daily": [
        "upandecnp.upandecnp.utils.alerts.check_upcoming_applications",
        "upandecnp.upandecnp.utils.alerts.check_low_stock",
        "upandecnp.upandecnp.utils.alerts.check_missed_applications",
        # roll the labour horizon forward and bring Work Management's actuals back
        "upandecnp.upandecnp.labour.scheduled_sync",
    ]
}

# Work Management's master plan asks installed apps what labour they will need (work_management.labour_sources).
work_management_labour_sources = ["upandecnp.upandecnp.labour.wm_labour_demand"]

# Testing
# -------

# before_tests = "upandecnp.install.before_tests"

# Overriding Methods
# ------------------------------
#
# override_whitelisted_methods = {
# 	"frappe.desk.doctype.event.event.get_events": "upandecnp.event.get_events"
# }
#
# each overriding function accepts a `data` argument;
# generated from the base implementation of the doctype dashboard,
# along with any modifications made in other Frappe apps
# override_doctype_dashboards = {
# 	"Task": "upandecnp.task.get_dashboard_data"
# }

# exempt linked doctypes from being automatically cancelled
#
# auto_cancel_exempted_doctypes = ["Auto Repeat"]

# Ignore links to specified DocTypes when deleting documents
# -----------------------------------------------------------

# ignore_links_on_delete = ["Communication", "ToDo"]

# Request Events
# ----------------
# before_request = ["upandecnp.utils.before_request"]
# Records who is using the field app. after_request, not before_request: token
# authentication happens after before_request runs, so there the user is still
# Guest for every call the mobile app makes.
after_request = ["upandecnp.upandecnp.utils.presence.record_presence"]

# Job Events
# ----------
# before_job = ["upandecnp.utils.before_job"]
# after_job = ["upandecnp.utils.after_job"]

# User Data Protection
# --------------------

# user_data_fields = [
# 	{
# 		"doctype": "{doctype_1}",
# 		"filter_by": "{filter_by}",
# 		"redact_fields": ["{field_1}", "{field_2}"],
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_2}",
# 		"filter_by": "{filter_by}",
# 		"partial": 1,
# 	},
# 	{
# 		"doctype": "{doctype_3}",
# 		"strict": False,
# 	},
# 	{
# 		"doctype": "{doctype_4}"
# 	}
# ]

# Authentication and authorization
# --------------------------------

# auth_hooks = [
# 	"upandecnp.auth.validate"
# ]

# Automatically update python controller files with type annotations for this app.
# export_python_type_annotations = True

# default_log_clearing_doctypes = {
# 	"Logging DocType Name": 30  # days to retain logs
# }

# Translation
# ------------
# List of apps whose translatable strings should be excluded from this app's translations.
# ignore_translatable_strings_from = []

fixtures = [
    # The workspace is a single Custom HTML Block; ship the block with it, or a
    # fresh site syncs a workspace pointing at something that isn't there.
    {"dt": "Custom HTML Block", "filters": [["name", "=", "UpandeCNP Navigation"]]},
    # The desk icon, opening the Crop Nutrition sidebar (workspace_sidebar/crop_nutrition.json).
    {"doctype": "Desktop Icon", "filters": [["name", "in", ["Crop Nutrition"]]]},
    # Fertilizer Store Request Workflow itself is no longer shipped as an
    # active fixture - the DocType it runs on is superseded by Material
    # Request and holds no rows (see upandecnp.patches - F-09). The states
    # and actions below are generic, reusable workflow vocabulary, not
    # specific to that one dead workflow, so they stay.
    {"dt": "Workflow State", "filters": [["name", "in", ["Requested", "Approved", "Issued", "Rejected"]]]},
    {"dt": "Workflow Action Master", "filters": [["name", "in", ["Approve", "Reject", "Issue"]]]},
]