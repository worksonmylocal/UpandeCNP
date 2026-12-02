# Crop Nutrition and Production: the contract

UpandeCNP (crop nutrition) and upande_production are separate apps. Each works through a small set of named
contracts, the way upande_scp (crop protection) and production do. Production runs on its own. Crop nutrition
needs production (`required_apps = ["upande_production"]`) because it keeps no farms, blocks or varieties.
Production only ever asks for crop nutrition through `frappe.get_hooks`. Hooks are read from installed apps
only, so when UpandeCNP is not installed every hook below returns nothing and production shows nothing
for it.

Every hook call on production's side runs inside its own try/except and logs a failure
(`frappe.log_error`). A broken plug-in loses only its own rows. The production page still loads.

## Production → crop nutrition (what CNP reads)

| Contract | Where | Payload | When | Without the other app |
|---|---|---|---|---|
| Master data: Farm, Production Unit (sections = group units, blocks = leaf units), Production Section, Production Variety, Production Crop Cycle, Production Harvest | CNP `upandecnp/upandecnp/production.py` (the only module that reads them) | `block(name)` returns the old Farm Block shape: `{name, block_name, section, farm, area_ha, tree_count, variety, planting_year, previous_year_yield_kg_ha, cost_center, crop (Nutrition Profile)}` | On every read: programme calculation, pages, field app | CNP cannot be installed without production |
| `units_context(names)` | production `production/logic/plugins.py`, read through CNP `production.context()` | `{unit: {unit_name, farm, section, section_name, production_section, variety, area_ha, plant_count, cycle, cycle_status, current_stage, cycle_week, days_to_harvest, labour: {entries, workers, person_days, days}}}` | Each time a CNP page or the dashboard loads (the `ctx_*` columns, Blocks, "From production" panel) | CNP's `context()` returns `{}` on an older production that lacks it, and the columns stay empty |
| Casual Labour Attendance (applicator register) | CNP `production.mark_attendance()` writes it, `attendance_status()` / `list_attendance` read it | One row per employee per day: `{employee, date, status, farm, note: "Block <name>", marked_by}` | When a supervisor marks applicators on the phone | CNP cannot be installed without production |
| Section flag `Production Section.uses_crop_nutrition` | Created by CNP (`install.ensure_section_flag`), read by both | Check | Decides which sections show CNP links in production and which blocks CNP pages list | Production ignores it if the column does not exist |
| Cost centre per block | `Production Unit.cost_center`, stamped by CNP onto Material Requests, Stock Entries and their rows | ERPNext GL entries | When fertiliser is issued from the store | No other path exists |

## Crop nutrition → production (hooks production reads)

| Hook (CNP `hooks.py`) | Read by production in | Payload | When | Without CNP |
|---|---|---|---|---|
| `production_nav` | `api/production.py: plugin_nav()` in `get_bootstrap` | `[{group, label, icon, url, doctype, section_flag}]`. An entry is dropped when the user cannot read `doctype`, and it shows only on sections that have `section_flag` on | On production app bootstrap (sidebar) | No Crop Nutrition group in the sidebar |
| `production_record_doctypes` | `api/record.py: record_doctypes()` | `[doctype]`, the CNP records production's record modal may open (CNP's app reuses the modal) | On every modal open or save | The modal refuses CNP doctypes |
| `production_protocol_feeding` | `production/logic/protocols.py: _feeding()` | `fn(section, variety, farm) -> {rows: [FEEDING_FIELDS], source: {label, url}} or None`. The last app that answers wins | When a protocol is shown or compared | The protocol shows no feeding |
| `production_unit_activity` (new) | `production/logic/plugins.py: unit_activity()` in `api/production.py: get_unit` | `fn(unit, limit) -> [{date, title, detail, source, url}]`, merged across apps, newest first, at most 20 | When a block or section opens in production's Blocks page (UnitDrawer, "From other apps") | `plugin_activity: []`, and the section is hidden |
| Fertiliser cost to block costing (implicit) | `production/logic/analytics.py: _inputs_by_cc()` | Expense GL on the block's cost centre: Material Issue Stock Entries made from CNP Material Requests carry `cost_center` | When stock is issued | No other path exists |

CNP's `unit_activity` (`upandecnp/upandecnp/contract.py`) returns the block's submitted fertiliser applications,
its leaf analyses, and the plan lines that are still Planned or Issued (each plan line is dated the first of its
month). For a section it covers the blocks under it. Each row links to `/nutrition_app#/<view>?open=<doctype>/<name>`.
Records are read with `frappe.get_list`, so the user's farm scoping applies.

## How SCP talks to production (the reference)

| Direction | Contract | Notes |
|---|---|---|
| SCP → production data | `common/planting.py` reads `Production Crop Cycle` through `Warehouse.custom_production_unit`, guarded by `production_available()` (`"upande_production" in frappe.get_installed_apps()`) | SCP keeps no planting record. Without production it falls back to `Warehouse.custom_crop` |
| SCP → people | `spray_plan_creator/reentry.py`: `notify_sprayed` (on spray end) and `notify_cleared` (scheduler, every 10 min) send bell and email notices: "sprayed, no entry until …", "safe to re-enter", "harvest may resume" | Notices to people, not data in production |
| SCP → production API | `reentry.get_entry_status(farm, crop)` → `[{house, farm, status: no_entry/harvest_held/clear, reentry_time, harvest_after, work_order, ended_at, cleared_at, products}]` | Documented as "the integration point for a production / harvest module". Production does not read it yet |
| production → SCP | `farm_map.py` reads SCP's geometry (Map Settings, Zone/Bed geojson) when the app is present | Guarded by table/app checks |

## Gaps

Done in this change:
- **CNP events on production's block**: the `production_unit_activity` hook. Production gathers it in `get_unit`,
  and `UnitDrawer` shows it under "From other apps". It is generic, so SCP can answer it too (sprays,
  re-entry).
- **Production context on CNP pages**: `units_context()` is production's read API. CNP's `production.context()` is
  the only caller, and app_api adds the `ctx_*` columns, the Blocks page figures and the dashboard's "From
  production" panel.

Proposed (larger, not done):
1. **Harvest safety from fertigation and foliar feeding.** `Fertigation Programme Row.pre_harvest_interval_days`
   exists, but nothing records when a foliar or drench feed went on a block. Option: a
   `production_harvest_holds` hook, `fn(units, on_date) -> {unit: {until, reason, source}}`, read by
   production's harvest entry (`save_harvest`) and the weekly plan's rule check (`logic/rules.py`, which already
   enforces the protocol's PHI). SCP's `get_entry_status` would answer the same hook. Production would then warn
   or block a harvest inside either app's interval.
2. **Fertiliser cost per block in production's costing, without GL.** Today the cost arrives only once the store
   issues stock (GL on the cost centre). Programme cost (planned) and the CNP budget never reach production. Option:
   a `production_unit_costs` hook, `fn(units, from, to) -> {unit: {planned, actual, source}}`, shown beside labour
   and inputs in `analytics.block_costs`.
3. **Applications as production work.** Applicators are marked as attendance only. Their labour is not a
   Casual Labour Work row on the block, so production's labour cost per block leaves out fertiliser rounds.
   This overlaps the CNP → Work Management labour module being built separately and should be decided there.
4. **Stage-driven planning.** CNP plans by calendar month. Production knows each cycle's stage and week
   (`units_context`). Nutrition Calendar events could be keyed to production stages (flush, flowering) so plan
   months move with the crop.
5. **Production reads SCP's re-entry status.** This is the same mechanism as (1). Show "no entry until …" on the
   block and in the weekly plan.
