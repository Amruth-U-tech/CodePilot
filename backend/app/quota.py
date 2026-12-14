"""Free daily quota for AI turns answered with the server's own keys.

Counters live in process memory and reset each UTC day (and on restart), which is
enough to protect the owner's keys in a free prototype. Learners who bring their own
key (BYOK) are never counted. A persistent store replaces this in the product plan.
"""
from collections import defaultdict, deque
from datetime import datetime, timezone
from time import monotonic

from . import config

_day = ""
_per_client: dict[str, int] = defaultdict(int)
_total = 0
_session_opens: dict[str, deque] = defaultdict(deque)


def _today() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def _roll():
    global _day, _total
    today = _today()
    if today != _day:
        _day, _total = today, 0
        _per_client.clear()


def remaining(client: str) -> int:
    _roll()
    return max(0, min(config.free_messages_per_client() - _per_client[client],
                      config.free_messages_global() - _total))


def take(client: str) -> bool:
    """Consume one free AI turn for this client; False when the daily quota is used up."""
    global _total
    if remaining(client) <= 0:
        return False
    _per_client[client] += 1
    _total += 1
    return True


def allow_session(client: str) -> bool:
    """Limit how many sessions one client may open per hour (sliding window)."""
    window, now = _session_opens[client], monotonic()
    while window and now - window[0] > 3600:
        window.popleft()
    if len(window) >= config.sessions_per_client_hour():
        return False
    window.append(now)
    return True


def reset():
    """Test helper."""
    global _day, _total
    _day, _total = "", 0
    _per_client.clear()
    _session_opens.clear()
