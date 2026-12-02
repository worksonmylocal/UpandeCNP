"""When a round falls: the calendar month and year of a Block Fertilizer Plan.

A plan names only its month. Seasons read "2026/2027" and straddle the year end, so the month alone does not say
which year: with a season starting in March, January of 2026/2027 is January 2027. The year a season starts in
comes from its name; the month it starts in is Crop Nutrition Planning Settings > Season starts in (January when
unset, which keeps every month in the first year).

A plan's application_year is the calendar year of the round when it says so: a pushed round that rolled past
December carries the next year. Plans made before the year was worked out per month carry the season's first
year on every month; those are read through the season start, so both kinds land on the same date.
"""

import re

import frappe
from frappe.utils import cint, get_last_day, getdate, nowdate

SETTINGS = "Crop Nutrition Planning Settings"
MONTHS = [
	"January", "February", "March", "April", "May", "June",
	"July", "August", "September", "October", "November", "December",
]


def season_start_year(season):
	"""Seasons read "2025/2026"; the first year is the one the season starts in."""
	match = re.search(r"(\d{4})", str(season or ""))
	return cint(match.group(1)) if match else 0


def season_start_month():
	"""1..12: the month a season starts in, from the settings (January when unset)."""
	value = None
	if frappe.get_meta(SETTINGS).has_field("season_start_month"):
		value = frappe.db.get_single_value(SETTINGS, "season_start_month")
	return MONTHS.index(value) + 1 if value in MONTHS else 1


def round_year(month, application_year=None, season=None, start_month=None):
	"""The calendar year a round in `month` falls in."""
	base = season_start_year(season)
	year = cint(application_year) or base or getdate(nowdate()).year
	if month not in MONTHS:
		return year
	start = start_month or season_start_month()
	# Still on the season's first year but in a month before the season starts: that month is next year's.
	if base and year == base and MONTHS.index(month) + 1 < start:
		year += 1
	return year


def round_start(month, application_year=None, season=None, start_month=None):
	"""The first day of the round's month, or None for a plan with no month."""
	if month not in MONTHS:
		return None
	year = round_year(month, application_year, season, start_month)
	return getdate(f"{year}-{MONTHS.index(month) + 1:02d}-01")


def round_end(month, application_year=None, season=None, start_month=None):
	start = round_start(month, application_year, season, start_month)
	return getdate(get_last_day(start)) if start else None


def month_passed(month, today_date, application_year=None, season=None, start_month=None):
	"""True once the round's whole month is behind today_date."""
	end = round_end(month, application_year, season, start_month)
	return bool(end) and getdate(today_date) > end
