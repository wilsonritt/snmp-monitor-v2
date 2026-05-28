from pydantic import BaseModel
from typing import Literal, Optional
from enum import Enum


class DeviceType(str, Enum):
    standard = "standard"
    zte_bng = "zte_bng"


class SnmpVersion(str, Enum):
    v1 = "1"
    v2c = "2c"


class DeviceCreate(BaseModel):
    name: str
    host: str
    community: str = ''
    version: SnmpVersion = SnmpVersion.v2c
    device_type: DeviceType = DeviceType.standard
    port: int = 161
    ssh_user: Optional[str] = None
    ssh_password: Optional[str] = None


class Device(DeviceCreate):
    id: str


class Target(BaseModel):
    index: str
    name: str
    description: str = ""
    mac: str = ""


class MetricPoint(BaseModel):
    timestamp: float
    in_bps: float = 0.0
    out_bps: float = 0.0


class SessionCreate(BaseModel):
    device_id: str
    target_index: str
    interval: float = 5.0
