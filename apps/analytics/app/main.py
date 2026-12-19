import hmac
import logging
import os
import time
import uuid

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from . import analytics
from .geo import haversine_km
from .schemas import (
    AreasRequest,
    BBoxRequest,
    DistanceRequest,
    NearbyRequest,
    PortfolioRequest,
    RadiusRequest,
)

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","msg":%(message)s}')
log = logging.getLogger("analytics")
API_KEY = os.getenv("ANALYTICS_API_KEY", "dev-internal-key")

app = FastAPI(title="PropertySphere Analytics & Geospatial Service", version="1.0.0",
              description="Stateless compute service. Owns no business data; Express sends authorized inputs.")


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    start = time.perf_counter()
    response = await call_next(request)
    response.headers["x-request-id"] = rid
    log.info('{"request_id":"%s","method":"%s","path":"%s","status":%d,"ms":%.1f}', rid, request.method, request.url.path, response.status_code, (time.perf_counter() - start) * 1000)
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(_req: Request, exc: RequestValidationError):
    errors = [{"loc": e["loc"], "msg": e["msg"]} for e in exc.errors()]
    return JSONResponse(status_code=422, content={"error": {"code": "VALIDATION_ERROR", "message": "Invalid request", "details": errors}})


def require_key(x_api_key: str | None = Header(default=None)):
    # Service-to-service auth; constant-time comparison.
    if not x_api_key or not hmac.compare_digest(x_api_key, API_KEY):
        raise HTTPException(status_code=401, detail="invalid api key")


@app.get("/health")
def health():
    return {"status": "ok", "service": "analytics"}


@app.get("/ready")
def ready():
    return {"status": "ready"}


@app.post("/geo/distance", dependencies=[Depends(require_key)])
def distance(req: DistanceRequest):
    return {"distance_km": round(haversine_km(req.a.lat, req.a.lng, req.b.lat, req.b.lng), 4)}


@app.post("/geo/radius", dependencies=[Depends(require_key)])
def radius(req: RadiusRequest):
    o = req.origin
    hits = [{"id": p.id, "distance_km": round(d, 4)} for p in req.points if (d := haversine_km(o.lat, o.lng, p.lat, p.lng)) <= req.radius_km]
    return {"results": sorted(hits, key=lambda h: h["distance_km"]), "count": len(hits), "method": "haversine"}


@app.post("/geo/nearby", dependencies=[Depends(require_key)])
def nearby(req: NearbyRequest):
    o = req.origin
    ranked = sorted(({"id": p.id, "distance_km": round(haversine_km(o.lat, o.lng, p.lat, p.lng), 4)} for p in req.points), key=lambda h: h["distance_km"])
    return {"results": ranked[: req.limit]}


@app.post("/geo/bbox", dependencies=[Depends(require_key)])
def bbox(req: BBoxRequest):
    if req.min_lat > req.max_lat or req.min_lng > req.max_lng:
        raise HTTPException(status_code=422, detail="min bounds must not exceed max bounds")
    return {"results": [p.id for p in req.points if req.min_lat <= p.lat <= req.max_lat and req.min_lng <= p.lng <= req.max_lng]}


@app.post("/geo/areas", dependencies=[Depends(require_key)])
def area_analytics(req: AreasRequest):
    return {"areas": analytics.areas(req.properties)}


@app.post("/analytics/portfolio", dependencies=[Depends(require_key)])
def portfolio(req: PortfolioRequest):
    return analytics.portfolio(req.properties, req.as_of, req.cap_rate)
