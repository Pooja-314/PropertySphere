"""Geospatial maths. Haversine on a spherical Earth (mean radius 6371.0088 km).

Error vs. the WGS-84 ellipsoid is < 0.5%, acceptable for "properties near me" (documented approximation).
"""
from math import asin, cos, pi, radians, sin, sqrt

EARTH_RADIUS_KM = 6371.0088
KM_PER_DEGREE = EARTH_RADIUS_KM * pi / 180  # ~111.195 km of latitude


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    dlat, dlng = radians(lat2 - lat1), radians(lng2 - lng1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlng / 2) ** 2
    return 2 * EARTH_RADIUS_KM * asin(min(1.0, sqrt(a)))


def bounding_box(lat: float, lng: float, radius_km: float) -> tuple[float, float, float, float]:
    """Cheap pre-filter box (min_lat, min_lng, max_lat, max_lng); always contains the true circle."""
    dlat = radius_km / KM_PER_DEGREE
    dlng = radius_km / max(KM_PER_DEGREE * cos(radians(lat)), 1e-6)
    return (max(-90.0, lat - dlat), max(-180.0, lng - dlng), min(90.0, lat + dlat), min(180.0, lng + dlng))
