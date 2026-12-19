"""Property analytics. Every metric, its formula and assumptions are listed in docs/architecture/analytics.md."""
from collections import defaultdict
from datetime import date

from .schemas import PropertyIn

AGING_BUCKETS = ((0, 30, "0-30"), (31, 60, "31-60"), (61, 90, "61-90"), (91, 10**6, "90+"))


def r2(x: float) -> float:
    return round(x + 0.0, 2)


def pct(n: float, d: float) -> float | None:
    return r2(n / d * 100) if d else None


def occupancy(units) -> dict:
    # Units under MAINTENANCE are not lettable; RESERVED counts as vacant (no rent is being earned yet).
    lettable = [u for u in units if u.status != "MAINTENANCE"]
    occupied = sum(1 for u in lettable if u.status == "OCCUPIED")
    return {"lettable_units": len(lettable), "occupied_units": occupied, "occupancy_rate_pct": pct(occupied, len(lettable))}


def arrears(items, as_of: date) -> dict:
    billed = sum(i.amount for i in items if i.due_date <= as_of)
    paid = sum(i.paid for i in items if i.due_date <= as_of)
    buckets = {label: 0.0 for *_, label in AGING_BUCKETS}
    overdue = 0.0
    for i in items:
        open_amt = i.amount - i.paid
        if open_amt <= 0 or i.due_date >= as_of:
            continue
        days = (as_of - i.due_date).days
        overdue += open_amt
        for lo, hi, label in AGING_BUCKETS:
            if lo <= days <= hi:
                buckets[label] += open_amt
    return {
        "billed": r2(billed), "collected": r2(paid), "outstanding_rent": r2(billed - paid),
        "arrears": r2(overdue), "arrears_aging": {k: r2(v) for k, v in buckets.items()},
        "collection_rate_pct": pct(paid, billed),
    }


def property_metrics(p: PropertyIn, as_of: date, cap_rate: float) -> dict:
    occ = occupancy(p.units)
    annual_contracted = 12 * sum(u.contracted_rent or 0 for u in p.units if u.status == "OCCUPIED")
    annual_potential = 12 * sum(u.contracted_rent or u.asking_rent for u in p.units)
    noi = annual_contracted - p.maintenance_cost_12m
    total_sqft = sum(u.area_sqft for u in p.units)
    ar = arrears(p.rent_items, as_of)
    valuation = {"income_value": r2(noi / cap_rate) if noi > 0 else None, "cap_rate_assumed": cap_rate,
                 "value_per_sqft": r2(p.market_value / total_sqft) if p.market_value and total_sqft else None,
                 "price_to_rent_ratio": r2(p.market_value / annual_potential) if p.market_value and annual_potential else None,
                 "indicator": None}
    if p.market_value and valuation["income_value"]:
        ratio = valuation["income_value"] / p.market_value
        valuation["indicator"] = "UNDERVALUED" if ratio > 1.1 else "OVERVALUED" if ratio < 0.9 else "FAIR"
    gross = pct(annual_contracted, p.market_value) if p.market_value else None
    net = pct(noi, p.market_value) if p.market_value else None
    score = performance_score(occ["occupancy_rate_pct"], ar["collection_rate_pct"], net)
    return {
        "property_id": p.id, "name": p.name, "city": p.city, "area": p.area, **occ,
        "annual_contracted_rent": r2(annual_contracted), "annual_potential_rent": r2(annual_potential),
        "vacancy_loss": r2(annual_potential - annual_contracted),
        "maintenance_cost_12m": r2(p.maintenance_cost_12m),
        "maintenance_cost_ratio_pct": pct(p.maintenance_cost_12m, annual_contracted),
        "net_operating_income": r2(noi), "gross_yield_pct": gross, "net_yield_pct": net,
        **ar, "valuation": valuation, "performance_score": score,
    }


def performance_score(occ_pct, collection_pct, net_yield_pct) -> float:
    """0-100: 40% occupancy, 30% collection, 30% net yield scaled against a 5% target (capped)."""
    o = (occ_pct or 0) / 100
    c = (collection_pct if collection_pct is not None else 100) / 100
    y = min(max((net_yield_pct or 0) / 5, 0), 1)
    return r2(100 * (0.4 * o + 0.3 * c + 0.3 * y))


def portfolio(props: list[PropertyIn], as_of: date, cap_rate: float) -> dict:
    rows = [property_metrics(p, as_of, cap_rate) for p in props]
    units = [u for p in props for u in p.units]
    items = [i for p in props for i in p.rent_items]
    mv = sum(p.market_value or 0 for p in props if p.market_value)
    noi_mv = sum(r["net_operating_income"] for r, p in zip(rows, props) if p.market_value)
    gross_mv = sum(r["annual_contracted_rent"] for r, p in zip(rows, props) if p.market_value)
    return {
        "as_of": as_of.isoformat(),
        "totals": {
            "properties": len(props), **occupancy(units), **arrears(items, as_of),
            "annual_contracted_rent": r2(sum(r["annual_contracted_rent"] for r in rows)),
            "maintenance_cost_12m": r2(sum(p.maintenance_cost_12m for p in props)),
            "market_value": r2(mv), "gross_yield_pct": pct(gross_mv, mv), "net_yield_pct": pct(noi_mv, mv),
        },
        "properties": sorted(rows, key=lambda r: r["performance_score"], reverse=True),
    }


def areas(props: list[PropertyIn]) -> list[dict]:
    groups: dict[tuple[str, str], list[PropertyIn]] = defaultdict(list)
    for p in props:
        groups[(p.city.strip().title(), p.area.strip().title())].append(p)
    out = []
    for (city, area), ps in groups.items():
        units = [u for p in ps for u in p.units]
        rents = [(u.contracted_rent or u.asking_rent) / u.area_sqft for u in units]
        out.append({
            "city": city, "area": area, "properties": len(ps), "units": len(units), **occupancy(units),
            "avg_rent": r2(sum(u.contracted_rent or u.asking_rent for u in units) / len(units)) if units else None,
            "avg_rent_per_sqft": r2(sum(rents) / len(rents)) if rents else None,
            "centroid": {"lat": round(sum(p.lat for p in ps) / len(ps), 6), "lng": round(sum(p.lng for p in ps) / len(ps), 6)},
        })
    return sorted(out, key=lambda a: (a["city"], a["area"]))
