from datetime import date
from typing import Literal

from pydantic import BaseModel, Field


class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)


class IdPoint(Point):
    id: str = Field(min_length=1, max_length=64)


class RadiusRequest(BaseModel):
    origin: Point
    radius_km: float = Field(gt=0, le=500)
    points: list[IdPoint] = Field(max_length=20000)


class NearbyRequest(BaseModel):
    origin: Point
    points: list[IdPoint] = Field(max_length=20000)
    limit: int = Field(default=10, ge=1, le=100)


class DistanceRequest(BaseModel):
    a: Point
    b: Point


class BBoxRequest(BaseModel):
    min_lat: float = Field(ge=-90, le=90)
    min_lng: float = Field(ge=-180, le=180)
    max_lat: float = Field(ge=-90, le=90)
    max_lng: float = Field(ge=-180, le=180)
    points: list[IdPoint] = Field(max_length=20000)


class UnitIn(BaseModel):
    id: str
    status: Literal["AVAILABLE", "RESERVED", "OCCUPIED", "MAINTENANCE"]
    area_sqft: int = Field(gt=0)
    asking_rent: float = Field(gt=0)
    contracted_rent: float | None = Field(default=None, gt=0)


class RentItem(BaseModel):
    amount: float = Field(gt=0)
    paid: float = Field(ge=0)
    due_date: date


class PropertyIn(BaseModel):
    id: str
    name: str
    city: str
    area: str
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    market_value: float | None = Field(default=None, gt=0)
    units: list[UnitIn] = Field(default_factory=list, max_length=2000)
    maintenance_cost_12m: float = Field(default=0, ge=0)
    rent_items: list[RentItem] = Field(default_factory=list, max_length=50000)


class PortfolioRequest(BaseModel):
    as_of: date
    cap_rate: float = Field(default=0.035, gt=0, lt=0.5)
    properties: list[PropertyIn] = Field(max_length=1000)


class AreasRequest(BaseModel):
    properties: list[PropertyIn] = Field(max_length=1000)
