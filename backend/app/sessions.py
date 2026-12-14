import asyncio
import secrets
from collections import deque
from dataclasses import dataclass, field
from time import monotonic
from uuid import uuid4
from .config import TTL
from .protocol import envelope
from .agent import build_graph

SEEN_LIMIT = 2048


@dataclass
class Session:
    id: str = field(default_factory=lambda: uuid4().hex)
    token: str = field(default_factory=lambda: secrets.token_urlsafe(32))
    touched: float = field(default_factory=monotonic)
    seq: int = 0
    events: deque = field(default_factory=lambda:deque(maxlen=384))
    seen: set = field(default_factory=set)
    seen_order: deque = field(default_factory=deque)
    turns: set = field(default_factory=set)
    turn_order: deque = field(default_factory=deque)
    tickets: dict = field(default_factory=dict)
    history: deque = field(default_factory=lambda:deque(maxlen=16))
    changed: asyncio.Event = field(default_factory=asyncio.Event)
    task: asyncio.Task | None = None
    active: str = ""
    pending: dict = field(default_factory=dict)
    graph: object = field(default_factory=build_graph)
    closed: bool = False
    # The learner's own model key for this session only (memory, never persisted or logged).
    byok: dict | None = field(default=None, repr=False)
    # Who opened the session (best-effort client address) for free-quota accounting.
    client: str = ""

    def ticket(self):
        self.tickets = {k:v for k,v in self.tickets.items() if v>monotonic()}
        if len(self.tickets)>=4:
            self.tickets.pop(next(iter(self.tickets)))
        ticket = secrets.token_urlsafe(32)
        self.tickets[ticket] = monotonic()+20
        return ticket

    def remember(self, event_id):
        """Bounded duplicate ledger: the oldest IDs age out instead of ending the session."""
        self.seen.add(event_id)
        self.seen_order.append(event_id)
        while len(self.seen_order) > SEEN_LIMIT:
            self.seen.discard(self.seen_order.popleft())

    async def emit(self, turn, kind, payload):
        if self.closed: return
        event = envelope(self.id,turn,kind,payload)
        self.seq += 1
        event["seq"] = self.seq
        self.events.append(event)
        if kind == "run.requested":
            self.pending = dict(payload,turn=turn)
        self.changed.set()

    def start_turn(self, turn):
        """Open a graph thread for this turn and drop checkpoints of earlier turns."""
        for old in self.turn_order:
            self.graph.checkpointer.delete_thread(old)
        self.turn_order.clear()
        self.turn_order.append(turn)
        self.turns.add(turn)
        if len(self.turns) > SEEN_LIMIT:
            self.turns = {turn}
        self.pending.clear()

    def close(self):
        self.closed = True
        if self.task: self.task.cancel()
        self.changed.set()
        self.tickets.clear()
        self.events.clear()
        self.history.clear()
        self.pending.clear()
        self.byok = None
        self.graph = None

registry: dict[str,Session] = {}

def purge():
    for key,session in list(registry.items()):
        if monotonic()-session.touched >= TTL:
            registry.pop(key).close()
