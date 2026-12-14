import json
import pytest
from fastapi.testclient import TestClient
from jsonschema import ValidationError
from app.config import ROOT
from app.main import app
from app.protocol import validate

def test_shared_contract():
    examples = json.loads((ROOT / "contracts/examples.json").read_text())
    validate(examples["valid"])
    with pytest.raises(ValidationError):
        validate(examples["invalid"])

def test_health():
    with TestClient(app, base_url="http://localhost") as client:
        assert client.get("/healthz").json()["ready"]
        assert client.get("/healthz", headers={"Host": "elsewhere"}).status_code == 400

def test_provider_failures_map_to_clear_messages():
    from app.routes import failure_message
    from app.model import NoModelAvailable
    class Status(Exception):
        def __init__(self,code):self.status_code=code
    assert "credits" in failure_message(Status(402))
    assert "rejected the API key" in failure_message(Status(401))
    assert "rejected the API key" in failure_message(NoModelAvailable("x",401))
    assert "unavailable" in failure_message(Status(503))
    assert "run your own Python" in failure_message(NoModelAvailable("x"))
    assert failure_message(ValueError("hf_secret")).startswith("Inference failed")
