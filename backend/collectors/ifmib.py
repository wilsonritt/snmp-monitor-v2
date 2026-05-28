import time
import asyncio
import logging
from typing import Optional
from puresnmp import Client, V2C, V1
from puresnmp.api.pythonic import PyWrapper
from .base import BaseCollector
from ..models import MetricPoint

log = logging.getLogger(__name__)

OID_IF_DESCR      = "1.3.6.1.2.1.2.2.1.2"
OID_IF_ALIAS      = "1.3.6.1.2.1.31.1.1.1.18"
OID_HC_IN_OCTETS  = "1.3.6.1.2.1.31.1.1.1.6"
OID_HC_OUT_OCTETS = "1.3.6.1.2.1.31.1.1.1.10"
MAX_64 = 2**64
MAX_RATE_BPS = 1e12   # 1 Tbps hard ceiling


def _decode(value: object) -> str:
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="replace").strip("\x00")
    return str(value)


def _suffix(oid: object, base: str) -> str:
    s = str(oid).lstrip(".")
    prefix = base.lstrip(".")
    return s[len(prefix) + 1:] if s.startswith(prefix) else s.split(".")[-1]


def _int(v: object) -> int:
    if v is None:
        return 0
    if hasattr(v, "value"):
        try:
            return int(v.value)
        except (TypeError, ValueError):
            pass
    try:
        return int(v)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return 0


class IfMibCollector(BaseCollector):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        # (ts_of_last_counter_change, in_oct, out_oct)
        # ts is ONLY updated when the counter VALUE changes — not every poll.
        self._prev: dict[str, tuple[float, int, int]] = {}
        # Last successfully computed rate, repeated when counter hasn't changed yet.
        self._last_point: dict[str, MetricPoint] = {}

    def _client(self) -> PyWrapper:
        cred = V1(self.community) if self.version == 1 else V2C(self.community)
        return PyWrapper(Client(self.host, cred, port=self.port))

    async def list_targets(self, search: str = "", limit: int = 0) -> list[dict]:
        client = self._client()
        names: dict[str, str] = {}
        async for vb in client.walk(OID_IF_DESCR):
            names[_suffix(vb.oid, OID_IF_DESCR)] = _decode(vb.value)

        aliases: dict[str, str] = {}
        try:
            async for vb in client.walk(OID_IF_ALIAS):
                aliases[_suffix(vb.oid, OID_IF_ALIAS)] = _decode(vb.value)
        except Exception:
            pass

        return [
            {"index": idx, "name": name, "description": aliases.get(idx, "")}
            for idx, name in sorted(
                names.items(), key=lambda x: int(x[0]) if x[0].isdigit() else 0
            )
        ]

    async def poll(self, target_index: str) -> Optional[MetricPoint]:
        oid_in  = f"{OID_HC_IN_OCTETS}.{target_index}"
        oid_out = f"{OID_HC_OUT_OCTETS}.{target_index}"
        now = time.time()

        client = self._client()
        raw = await asyncio.wait_for(client.multiget([oid_in, oid_out]), timeout=10.0)
        in_oct  = _int(raw[0])
        out_oct = _int(raw[1])

        # Both zero: skip without touching baseline.
        if in_oct == 0 and out_oct == 0:
            return None

        prev = self._prev.get(target_index)

        if prev is None:
            # First valid read → establish baseline (record when we saw this value).
            self._prev[target_index] = (now, in_oct, out_oct)
            return None

        prev_ts, prev_in, prev_out = prev

        # ── Key fix for ZTE (and any device that updates counters slower than poll rate) ──
        # The SNMP agent updates ifHC counters every N seconds (e.g. 10s on ZTE BNG).
        # Between updates, every poll returns the SAME counter value.  If we compute
        # rate = delta_bytes / poll_interval we get N× the actual rate (spike).
        # Solution: only recompute the rate when the counter actually changes.
        # Between changes, repeat the last known rate so the chart stays continuous.
        if in_oct == prev_in and out_oct == prev_out:
            last = self._last_point.get(target_index)
            if last is not None:
                return MetricPoint(timestamp=now, in_bps=last.in_bps, out_bps=last.out_bps)
            return None  # waiting for first rate

        # Counter changed → zero-baseline transition guard (avoids spike on first real read)
        if (prev_in == 0 and in_oct > 0) or (prev_out == 0 and out_oct > 0):
            self._prev[target_index] = (now, in_oct, out_oct)
            return None

        # dt = time elapsed since the counter LAST CHANGED (not since last poll).
        # This correctly accounts for 10s update cycles at 1s polling intervals.
        dt = now - prev_ts
        if dt <= 0:
            return None

        delta_in  = in_oct  - prev_in
        delta_out = out_oct - prev_out
        if delta_in  < 0: delta_in  += MAX_64
        if delta_out < 0: delta_out += MAX_64

        in_bps  = max(0.0, delta_in  * 8 / dt)
        out_bps = max(0.0, delta_out * 8 / dt)

        if in_bps > MAX_RATE_BPS or out_bps > MAX_RATE_BPS:
            log.warning("ifmib idx=%s  ceiling exceeded (%.1fG/%.1fG), resetting baseline",
                        target_index, in_bps/1e9, out_bps/1e9)
            self._prev[target_index] = (now, in_oct, out_oct)
            self._last_point.pop(target_index, None)
            return None

        # Update baseline only when counter changes (preserve the change timestamp).
        self._prev[target_index] = (now, in_oct, out_oct)
        point = MetricPoint(timestamp=now, in_bps=in_bps, out_bps=out_bps)
        self._last_point[target_index] = point
        log.debug("ifmib idx=%s  rate in=%.1fG out=%.1fG dt=%.1fs",
                  target_index, in_bps/1e9, out_bps/1e9, dt)
        return point
