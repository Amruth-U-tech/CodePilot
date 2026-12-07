import json
from uuid import uuid4

from jsonschema import Draft7Validator
from .config import ROOT

validate = Draft7Validator(json.loads((ROOT / "contracts/events.v1.json").read_text())).validate

def envelope(session, turn, kind, payload):
    event = dict(v=1, event_id=uuid4().hex, session_id=session, turn_id=turn, type=kind, payload=payload)
    validate(event)
    return event
