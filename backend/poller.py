import asyncio
import random
import uuid
from typing import Dict, Optional
from .collectors.ifmib import IfMibCollector
from .collectors.zte_pppoe import ZtePppoeCollector
from .ws_manager import ws_manager
from .models import Device, DeviceType


class MonitorSession:
    def __init__(self, session_id: str, device: Device, target_index: str, interval: float):
        self.session_id = session_id
        self.device = device
        self.target_index = target_index
        self.interval = max(1.0, interval)
        self._task: Optional[asyncio.Task] = None

        version = 1 if device.version == "1" else 2
        if device.device_type == DeviceType.zte_bng:
            self.collector = ZtePppoeCollector(
                device.host, device.ssh_user or '', device.ssh_password or '', device.port or 22
            )
        else:
            self.collector = IfMibCollector(device.host, device.community, version, device.port)

    def start(self):
        self._task = asyncio.create_task(self._run())

    def stop(self):
        if self._task and not self._task.done():
            self._task.cancel()
        if hasattr(self.collector, 'close'):
            self.collector.close()

    async def _run(self):
        while True:
            try:
                point = await self.collector.poll(self.target_index)
                if point:
                    await ws_manager.broadcast(self.session_id, {
                        "type": "metric",
                        "timestamp": point.timestamp,
                        "in_bps": point.in_bps,
                        "out_bps": point.out_bps,
                    })
            except asyncio.CancelledError:
                break
            except Exception as exc:
                await ws_manager.broadcast(self.session_id, {
                    "type": "error",
                    "message": str(exc),
                })
            # Jitter up to 25 % of the interval breaks phase-lock with
            # device counter update cycles (prevents aliasing oscillation).
            jitter = random.uniform(0.0, self.interval * 0.25)
            await asyncio.sleep(self.interval + jitter)


_sessions: Dict[str, MonitorSession] = {}


def create_session(device: Device, target_index: str, interval: float = 5.0) -> str:
    session_id = str(uuid.uuid4())
    session = MonitorSession(session_id, device, target_index, interval)
    _sessions[session_id] = session
    session.start()
    return session_id


def stop_session(session_id: str):
    session = _sessions.pop(session_id, None)
    if session:
        session.stop()
