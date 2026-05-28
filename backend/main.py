import uuid
import asyncio
import logging
from pathlib import Path

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(name)s %(levelname)s %(message)s",
)
# Use DEBUG for the collectors when diagnosing SNMP issues
logging.getLogger("backend.collectors").setLevel(logging.DEBUG)
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException, Header, Depends
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from .models import Device, DeviceCreate, DeviceType, SessionCreate
from .ws_manager import ws_manager
from .poller import create_session, stop_session
from .collectors.ifmib import IfMibCollector
from .collectors.zte_pppoe import ZtePppoeCollector
from . import captcha

app = FastAPI(title="SNMP Monitor")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_devices: dict[str, Device] = {}


# ── Auth ──────────────────────────────────────────────────────────────────────

class CaptchaVerifyRequest(BaseModel):
    id: str
    answer: int


async def require_token(authorization: str | None = Header(default=None)) -> None:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token de acesso necessário")
    token = authorization.removeprefix("Bearer ")
    if not captcha.is_valid_token(token):
        raise HTTPException(status_code=401, detail="Token inválido")


@app.get("/api/captcha")
async def get_captcha():
    cid, question = captcha.create_challenge()
    return {"id": cid, "question": question}


@app.post("/api/captcha/verify")
async def verify_captcha(body: CaptchaVerifyRequest):
    token = captcha.verify_challenge(body.id, body.answer)
    if token is None:
        raise HTTPException(status_code=400, detail="Resposta incorreta ou desafio expirado")
    return {"token": token}


# ── Devices ──────────────────────────────────────────────────────────────────

@app.post("/api/devices", response_model=Device, dependencies=[Depends(require_token)])
async def add_device(payload: DeviceCreate):
    device = Device(id=str(uuid.uuid4()), **payload.model_dump())
    _devices[device.id] = device
    return device


@app.get("/api/devices", response_model=list[Device])
async def list_devices():
    return list(_devices.values())


@app.delete("/api/devices/{device_id}", dependencies=[Depends(require_token)])
async def remove_device(device_id: str):
    if device_id not in _devices:
        raise HTTPException(status_code=404, detail="Device not found")
    del _devices[device_id]
    return {"ok": True}


# ── Targets ───────────────────────────────────────────────────────────────────

@app.get("/api/devices/{device_id}/targets")
async def list_targets(device_id: str, search: str = "", limit: int = 200):
    device = _devices.get(device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")

    version = 1 if device.version == "1" else 2
    collector: IfMibCollector | ZtePppoeCollector
    if device.device_type == DeviceType.zte_bng:
        collector = ZtePppoeCollector(
            device.host, device.ssh_user or '', device.ssh_password or '', device.port or 22
        )
    else:
        collector = IfMibCollector(device.host, device.community, version, device.port)

    try:
        return await asyncio.wait_for(
            collector.list_targets(search=search, limit=limit),
            timeout=90.0,
        )
    except asyncio.TimeoutError:
        raise HTTPException(status_code=504, detail="Timeout ao listar alvos (>90s).")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


# ── Sessions ──────────────────────────────────────────────────────────────────

@app.post("/api/sessions", dependencies=[Depends(require_token)])
async def start_session(payload: SessionCreate):
    device = _devices.get(payload.device_id)
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    session_id = create_session(device, payload.target_index, payload.interval)
    return {"session_id": session_id}


@app.delete("/api/sessions/{session_id}", dependencies=[Depends(require_token)])
async def end_session(session_id: str):
    stop_session(session_id)
    return {"ok": True}


# ── WebSocket ─────────────────────────────────────────────────────────────────

@app.websocket("/ws/{session_id}")
async def websocket_endpoint(websocket: WebSocket, session_id: str):
    await ws_manager.connect(session_id, websocket)
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        ws_manager.disconnect(session_id, websocket)


# ── SPA fallback ──────────────────────────────────────────────────────────────

_frontend_dist = Path(__file__).parent.parent / "frontend" / "dist"

if _frontend_dist.exists():
    app.mount("/assets", StaticFiles(directory=str(_frontend_dist / "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str):
        return FileResponse(str(_frontend_dist / "index.html"))
