import uuid
import time
import random

# id -> (answer, expires_at)
_challenges: dict[str, tuple[int, float]] = {}
_valid_tokens: set[str] = set()

_CHALLENGE_TTL = 300  # 5 min to answer


def create_challenge() -> tuple[str, str]:
    _purge_expired()
    a, b = random.randint(2, 9), random.randint(2, 9)
    if random.random() < 0.5:
        question, answer = f"{a} + {b} = ?", a + b
    else:
        question, answer = f"{a} × {b} = ?", a * b
    cid = str(uuid.uuid4())
    _challenges[cid] = (answer, time.monotonic() + _CHALLENGE_TTL)
    return cid, question


def verify_challenge(challenge_id: str, answer: int) -> str | None:
    _purge_expired()
    entry = _challenges.pop(challenge_id, None)
    if entry is None:
        return None
    expected, expires = entry
    if time.monotonic() > expires or answer != expected:
        return None
    token = str(uuid.uuid4())
    _valid_tokens.add(token)
    return token


def is_valid_token(token: str) -> bool:
    return token in _valid_tokens


def _purge_expired() -> None:
    now = time.monotonic()
    expired = [k for k, (_, exp) in _challenges.items() if now > exp]
    for k in expired:
        del _challenges[k]
