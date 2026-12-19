"""Micro-benchmark: radius filtering cost vs candidate count (in-process, no HTTP). Run: python -m benchmarks.bench_geo"""
import random
import time

from fastapi.testclient import TestClient

from app.geo import haversine_km
from app.main import app

random.seed(7)
for n in (1_000, 10_000, 20_000):
    pts = [(30.7 + random.uniform(-0.5, 0.5), 76.8 + random.uniform(-0.5, 0.5)) for _ in range(n)]
    t = time.perf_counter()
    hits = sum(1 for la, ln in pts if haversine_km(30.74, 76.78, la, ln) <= 10)
    ms = (time.perf_counter() - t) * 1000
    print(f"haversine radius n={n:>6}: {ms:7.2f} ms ({hits} within 10 km)")

client = TestClient(app)
body = {"origin": {"lat": 30.74, "lng": 76.78}, "radius_km": 10, "points": [{"id": str(i), "lat": 30.7 + random.uniform(-0.5, 0.5), "lng": 76.8 + random.uniform(-0.5, 0.5)} for i in range(500)]}
t = time.perf_counter()
for _ in range(50):
    client.post("/geo/radius", json=body, headers={"x-api-key": "dev-internal-key"})
print(f"POST /geo/radius (500 candidates, incl. validation): {(time.perf_counter() - t) * 1000 / 50:.2f} ms avg over 50 calls")
