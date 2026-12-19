from datetime import date

import pytest
from fastapi.testclient import TestClient  # httpx-based

from app.analytics import arrears, performance_score, portfolio
from app.geo import bounding_box, haversine_km
from app.main import app
from app.schemas import PropertyIn, RentItem

H = {"x-api-key": "dev-internal-key"}


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def prop(**kw):
    base = {"id": "p1", "name": "Sunrise", "city": "Chandigarh", "area": "Sector 8", "lat": 30.74, "lng": 76.79, "market_value": 12_000_000,
                "units": [{"id": "u1", "status": "OCCUPIED", "area_sqft": 1000, "asking_rent": 30000, "contracted_rent": 30000},
                       {"id": "u2", "status": "AVAILABLE", "area_sqft": 1000, "asking_rent": 30000},
                       {"id": "u3", "status": "MAINTENANCE", "area_sqft": 500, "asking_rent": 15000}],
                "maintenance_cost_12m": 36000,
                "rent_items": [{"amount": 30000, "paid": 30000, "due_date": "2026-10-05"},
                            {"amount": 30000, "paid": 10000, "due_date": "2026-11-05"},
                            {"amount": 30000, "paid": 0, "due_date": "2026-12-05"},
                            {"amount": 30000, "paid": 0, "due_date": "2027-01-05"}]}
    base.update(kw)
    return PropertyIn(**base)


# ---- geospatial correctness ----
def test_haversine_known_distances():
    assert haversine_km(0, 0, 0, 0) == 0
    assert abs(haversine_km(28.6139, 77.2090, 19.0760, 72.8777) - 1148.1) < 1  # Delhi-Mumbai great circle
    assert abs(haversine_km(0, 0, 0, 1) - 111.195) < 0.01  # 1 degree on the equator
    assert abs(haversine_km(30.7398, 76.7827, 30.7046, 76.7179) - haversine_km(30.7046, 76.7179, 30.7398, 76.7827)) < 1e-9


def test_bounding_box_contains_circle():
    min_lat, min_lng, max_lat, max_lng = bounding_box(30.74, 76.78, 10)
    assert haversine_km(30.74, 76.78, max_lat, 76.78) >= 9.99
    assert haversine_km(30.74, 76.78, 30.74, max_lng) >= 9.99
    assert min_lat < 30.74 < max_lat and min_lng < 76.78 < max_lng


def test_radius_filters_and_sorts(client):
    body = {"origin": {"lat": 30.7398, "lng": 76.7827}, "radius_km": 10,
            "points": [{"id": "mohali", "lat": 30.7046, "lng": 76.7179}, {"id": "s17", "lat": 30.7410, "lng": 76.7790}, {"id": "delhi", "lat": 28.6139, "lng": 77.209}]}
    r = client.post("/geo/radius", json=body, headers=H)
    assert r.status_code == 200
    assert [x["id"] for x in r.json()["results"]] == ["s17", "mohali"]


def test_nearby_bbox_distance(client):
    pts = [{"id": str(i), "lat": 30 + i / 100, "lng": 76} for i in range(20)]
    r = client.post("/geo/nearby", json={"origin": {"lat": 30, "lng": 76}, "points": pts, "limit": 3}, headers=H)
    assert [x["id"] for x in r.json()["results"]] == ["0", "1", "2"]
    r = client.post("/geo/bbox", json={"min_lat": 30.05, "min_lng": 75, "max_lat": 30.1, "max_lng": 77, "points": pts}, headers=H)
    assert r.json()["results"] == ["5", "6", "7", "8", "9", "10"]
    r = client.post("/geo/distance", json={"a": {"lat": 0, "lng": 0}, "b": {"lat": 0, "lng": 1}}, headers=H)
    assert r.json()["distance_km"] == pytest.approx(111.195, abs=0.01)


@pytest.mark.parametrize("bad", [{"lat": 91, "lng": 0}, {"lat": 0, "lng": -181}, {"lat": "x", "lng": 0}])
def test_rejects_invalid_coordinates(client, bad):
    r = client.post("/geo/radius", json={"origin": bad, "radius_km": 5, "points": []}, headers=H)
    assert r.status_code == 422
    assert r.json()["error"]["code"] == "VALIDATION_ERROR"


def test_rejects_inverted_bbox_and_bad_radius(client):
    assert (client.post("/geo/bbox", json={"min_lat": 31, "min_lng": 75, "max_lat": 30, "max_lng": 77, "points": []}, headers=H)).status_code == 422
    assert (client.post("/geo/radius", json={"origin": {"lat": 0, "lng": 0}, "radius_km": 0, "points": []}, headers=H)).status_code == 422


def test_requires_api_key(client):
    assert (client.post("/geo/distance", json={"a": {"lat": 0, "lng": 0}, "b": {"lat": 0, "lng": 0}})).status_code == 401
    assert (client.post("/geo/distance", json={"a": {"lat": 0, "lng": 0}, "b": {"lat": 0, "lng": 0}}, headers={"x-api-key": "wrong"})).status_code == 401
    assert (client.get("/health")).json()["status"] == "ok"


# ---- analytics correctness (hand-computed expectations) ----
def test_property_metrics_hand_computed():
    out = portfolio([prop()], date(2026, 12, 19), 0.035)
    p = out["properties"][0]
    assert p["lettable_units"] == 2 and p["occupied_units"] == 1 and p["occupancy_rate_pct"] == 50.0
    assert p["annual_contracted_rent"] == 360000
    assert p["annual_potential_rent"] == 900000  # 30k + 30k + 15k asking/contracted x 12
    assert p["net_operating_income"] == 324000
    assert p["gross_yield_pct"] == 3.0   # 360000 / 12,000,000
    assert p["net_yield_pct"] == 2.7     # 324000 / 12,000,000
    assert p["maintenance_cost_ratio_pct"] == 10.0
    # billed = 3 items due on/before as_of = 90000; collected 40000
    assert p["billed"] == 90000 and p["collected"] == 40000 and p["outstanding_rent"] == 50000
    assert p["arrears"] == 50000
    assert p["arrears_aging"] == {"0-30": 30000, "31-60": 20000, "61-90": 0, "90+": 0}
    assert p["collection_rate_pct"] == 44.44
    v = p["valuation"]
    assert v["income_value"] == round(324000 / 0.035, 2)


def test_valuation_indicator_bands():
    # income value 324000/0.035 = 9,257,142 vs market 12M -> ratio 0.77 -> OVERVALUED
    assert portfolio([prop()], date(2026, 12, 19), 0.035)["properties"][0]["valuation"]["indicator"] == "OVERVALUED"
    assert portfolio([prop(market_value=9_000_000)], date(2026, 12, 19), 0.035)["properties"][0]["valuation"]["indicator"] == "FAIR"
    assert portfolio([prop(market_value=5_000_000)], date(2026, 12, 19), 0.035)["properties"][0]["valuation"]["indicator"] == "UNDERVALUED"


def test_missing_market_value_and_empty_portfolio():
    p = portfolio([prop(market_value=None)], date(2026, 12, 19), 0.035)["properties"][0]
    assert p["gross_yield_pct"] is None and p["valuation"]["indicator"] is None
    empty = portfolio([], date(2026, 12, 19), 0.035)["totals"]
    assert empty["occupancy_rate_pct"] is None and empty["collection_rate_pct"] is None


def test_arrears_ignores_future_and_paid_items():
    items = [RentItem(amount=100, paid=100, due_date=date(2026, 1, 1)), RentItem(amount=100, paid=0, due_date=date(2027, 1, 1))]
    a = arrears(items, date(2026, 6, 1))
    assert a["arrears"] == 0 and a["outstanding_rent"] == 0 and a["collection_rate_pct"] == 100.0


def test_performance_score_bounds():
    assert performance_score(100, 100, 10) == 100
    assert performance_score(0, 0, -5) == 0
    assert performance_score(None, None, None) == 30  # no billing yet counts as full collection


def test_portfolio_and_areas_endpoints(client):
    payload = {"as_of": "2026-12-19", "properties": [prop().model_dump(mode="json"), prop(id="p2", area="sector 8 ", market_value=None).model_dump(mode="json")]}
    r = client.post("/analytics/portfolio", json=payload, headers=H)
    assert r.status_code == 200 and r.json()["totals"]["properties"] == 2
    r = client.post("/geo/areas", json={"properties": payload["properties"]}, headers=H)
    areas = r.json()["areas"]
    assert len(areas) == 1 and areas[0]["properties"] == 2 and areas[0]["area"] == "Sector 8"
    bad = client.post("/analytics/portfolio", json={"as_of": "not-a-date", "properties": []}, headers=H)
    assert bad.status_code == 422
