import re
import time
import asyncio
import logging
from typing import Optional

import asyncssh

from .base import BaseCollector
from ..models import MetricPoint

log = logging.getLogger(__name__)

_ANSI = re.compile(r'\x1b\[[0-9;]*[A-Za-z]|\r')
_RE_USER_ROW = re.compile(
    r'^\s*(\d+)\s+(\S+)\s+(\S+).*?'
    r'([\da-fA-F]{4}\.[\da-fA-F]{4}\.[\da-fA-F]{4})\s+'
    r'(\S+)\s+'
    r'(\d{4}/\d{2}/\d{2}\s+\d{2}:\d{2}:\d{2})',
    re.MULTILINE,
)
_RE_UP   = re.compile(r'upBytes\(Bytes\)\s*:\s*(\d+)\s+upCycleCount\s*:\s*(\d+)')
_RE_DOWN = re.compile(r'downBytes\(Bytes\)\s*:\s*(\d+)\s+downCycleCount\s*:\s*(\d+)')


def _strip(text: str) -> str:
    return _ANSI.sub('', text)


def _bare_user(username: str) -> str:
    """Strip @domain so ZTE accepts the username in CLI commands."""
    return username.split('@')[0]


def _to64(cycle: int, octets: int) -> int:
    return cycle * (2 ** 32) + octets


async def _drain_prompt(proc, timeout: float) -> str:
    """Read stdout until the CLI prompt (#) appears or timeout expires."""
    buf = ''
    deadline = asyncio.get_event_loop().time() + timeout
    while True:
        remaining = deadline - asyncio.get_event_loop().time()
        if remaining <= 0:
            break
        try:
            chunk = await asyncio.wait_for(
                proc.stdout.read(4096), timeout=min(0.5, remaining)
            )
            buf += chunk
        except asyncio.TimeoutError:
            pass
        if _strip(buf).rstrip().endswith('#'):
            break
    return buf


class _SshShell:
    """Persistent interactive SSH shell for ZTE BNG CLI."""

    def __init__(self, conn: asyncssh.SSHClientConnection, proc) -> None:
        self._conn = conn
        self._proc = proc
        self._lock = asyncio.Lock()
        self._closed = False

    @classmethod
    async def open(cls, host: str, port: int, username: str, password: str) -> '_SshShell':
        conn = await asyncssh.connect(
            host, port=port, username=username, password=password, known_hosts=None,
        )
        proc = await conn.create_process(
            request_pty=True, term_type='vt100', term_size=(220, 50)
        )
        shell = cls(conn, proc)
        await _drain_prompt(proc, 10.0)
        proc.stdin.write('terminal length 0\n')
        await _drain_prompt(proc, 5.0)
        log.debug('zte_pppoe: SSH shell ready on %s:%d', host, port)
        return shell

    @property
    def is_alive(self) -> bool:
        return not self._closed and not self._conn.is_closed()

    async def run(self, cmd: str, timeout: float = 30.0) -> str:
        async with self._lock:
            self._proc.stdin.write(cmd + '\n')
            return _strip(await _drain_prompt(self._proc, timeout))

    def close(self) -> None:
        self._closed = True
        try:
            self._proc.close()
        except Exception:
            pass
        try:
            self._conn.close()
        except Exception:
            pass


class ZtePppoeCollector(BaseCollector):
    def __init__(self, host: str, ssh_user: str, ssh_password: str, port: int = 22) -> None:
        super().__init__(host=host, community='', version=2, port=port)
        self.ssh_user = ssh_user
        self.ssh_password = ssh_password
        self._shell: Optional[_SshShell] = None
        self._shell_lock = asyncio.Lock()
        self._prev: dict[str, tuple[float, int, int]] = {}
        self._uid_cache: dict[str, str] = {}
        # Targets that have passed the 2-sample warm-up and can emit metrics
        self._ready: set[str] = set()

    async def _get_shell(self) -> _SshShell:
        async with self._shell_lock:
            if self._shell and self._shell.is_alive:
                return self._shell
            if self._shell:
                self._shell.close()
            self._shell = await _SshShell.open(
                self.host, self.port, self.ssh_user, self.ssh_password
            )
            return self._shell

    async def _reset_shell(self) -> None:
        async with self._shell_lock:
            if self._shell:
                self._shell.close()
                self._shell = None

    def close(self) -> None:
        if self._shell:
            self._shell.close()
            self._shell = None

    # ── list_targets uses a temporary connection (called infrequently) ─────────

    async def list_targets(self, search: str = '', limit: int = 200) -> list[dict]:
        if not search.strip():
            return []

        async with asyncssh.connect(
            self.host, port=self.port, username=self.ssh_user,
            password=self.ssh_password, known_hosts=None,
        ) as conn:
            async with conn.create_process(
                request_pty=True, term_type='vt100', term_size=(220, 50)
            ) as proc:
                await _drain_prompt(proc, 10.0)
                proc.stdin.write('terminal length 0\n')
                await _drain_prompt(proc, 5.0)
                proc.stdin.write(
                    f'show subscriber user-name {_bare_user(search.strip())}\n'
                )
                raw = _strip(await _drain_prompt(proc, 30.0))

        results: list[dict] = []
        for m in _RE_USER_ROW.finditer(raw):
            uid, username, ip, mac, iface, created = m.groups()
            results.append({
                'index': username,
                'name': username,
                'description': iface,
                'mac': mac,
                'vlan': '',
                'ip': ip,
                'uid': uid,
                'created': created,
            })
            if len(results) >= limit:
                break
        return results

    # ── poll reuses the persistent shell ──────────────────────────────────────

    async def poll(self, target_index: str) -> Optional[MetricPoint]:
        try:
            shell = await self._get_shell()

            uid = self._uid_cache.get(target_index)
            if uid is None:
                raw = await shell.run(
                    f'show subscriber user-name {_bare_user(target_index)}'
                )
                m = _RE_USER_ROW.search(raw)
                if not m:
                    log.warning('zte_pppoe: subscriber %r not found', target_index)
                    return None
                uid = m.group(1)
                self._uid_cache[target_index] = uid

            stat_raw = await shell.run(f'show subscriber user-identify {uid}')

        except Exception as exc:
            log.warning('zte_pppoe: SSH error (%s), will reconnect on next poll', exc)
            await self._reset_shell()
            # Keep _prev so rate is still estimable after reconnect;
            # clear _ready so first post-reconnect delta is verified.
            self._ready.discard(target_index)
            return None

        if not _RE_UP.search(stat_raw):
            # UID stale (subscriber reconnected) — invalidate and re-baseline
            self._uid_cache.pop(target_index, None)
            self._prev.pop(target_index, None)
            self._ready.discard(target_index)
            log.debug('zte_pppoe: no counters for uid=%s, invalidating cache', uid)
            return None

        up_total = sum(
            _to64(int(cyc), int(octs)) for octs, cyc in _RE_UP.findall(stat_raw)
        )
        down_total = sum(
            _to64(int(cyc), int(octs)) for octs, cyc in _RE_DOWN.findall(stat_raw)
        )

        now = time.time()
        prev = self._prev.get(target_index)
        self._prev[target_index] = (now, up_total, down_total)

        if prev is None:
            # Sample 1: baseline set, wait for sample 2
            return None

        # Sample 2: first delta — timing can be off (SSH setup, UID lookup).
        # Store the refreshed baseline and skip; sample 3 onwards is reliable.
        if target_index not in self._ready:
            self._ready.add(target_index)
            return None

        prev_ts, prev_up, prev_down = prev
        dt = now - prev_ts
        if dt <= 0:
            return None

        return MetricPoint(
            timestamp=now,
            in_bps=max(0.0, (up_total - prev_up) * 8 / dt),
            out_bps=max(0.0, (down_total - prev_down) * 8 / dt),
        )
