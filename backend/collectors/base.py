from abc import ABC, abstractmethod
from typing import Optional
from ..models import MetricPoint


class BaseCollector(ABC):
    def __init__(self, host: str, community: str, version: int = 2, port: int = 161):
        self.host = host
        self.community = community
        self.version = version
        self.port = port

    @abstractmethod
    async def list_targets(self) -> list[dict]:
        pass

    @abstractmethod
    async def poll(self, target_index: str) -> Optional[MetricPoint]:
        pass
