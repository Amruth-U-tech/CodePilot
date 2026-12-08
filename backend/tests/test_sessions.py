from uuid import uuid4
import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from app.main import app
from app.config import ORIGIN,TTL
from app.sessions import SEEN_LIMIT, Session, registry
from app.protocol import envelope

@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("CODEPILOT_PAIRING_SECRET","local-test")
    with TestClient(app,base_url="http://localhost") as c:yield c

def test_pairing_replay_ownership_and_delete(client):
    headers={"origin":ORIGIN,"authorization":"Bearer local-test"}
    assert client.post("/v1/sessions").status_code==403
    response=client.post("/v1/sessions",headers=headers)
    assert response.status_code==201
    s=response.json()
    path="/v1/sessions/"+s["session_id"]
    headers["authorization"]="Bearer "+s["token"]
    assert client.post(path+"/tickets",headers={**headers,"origin":"https://unrelated.invalid"}).status_code==403
    assert client.post(path+"/tickets",headers={**headers,"authorization":"Bearer wrong"}).status_code==403
    turn=uuid4().hex
    def open_socket():return client.websocket_connect("ws://localhost"+path+"/events",headers={"origin":ORIGIN})
    def send_auth(ws,ticket,after):
        ws.send_json({"ticket":ticket})
        ws.send_json(envelope(s["session_id"],turn,"resume",{"after":after}))
    msg=envelope(s["session_id"],turn,"turn.submit",{"text":"run java","context":"","source":"","mode":"solve","evidence":""})
    with open_socket() as ws:
        send_auth(ws,s["ticket"],0)
        ws.send_json(msg); ws.send_json(msg)
        assert ws.receive_json()["type"]=="assistant.delta"
        assert ws.receive_json()["type"]=="turn.done"
    with pytest.raises(WebSocketDisconnect),open_socket() as ws:
        send_auth(ws,s["ticket"],0)
        ws.receive_json()
    ticket=client.post(path+"/tickets",headers=headers).json()["ticket"]
    with open_socket() as ws:
        send_auth(ws,ticket,1)
        assert ws.receive_json()["seq"]==2
    assert client.delete(path,headers=headers).status_code==204
    assert client.delete(path,headers=headers).status_code==204

def test_idle_expiry(client):
    headers={"origin":ORIGIN,"authorization":"Bearer local-test"}
    s=client.post("/v1/sessions",headers=headers).json()
    registry[s["session_id"]].touched-=TTL+1
    headers["authorization"]="Bearer "+s["token"]
    assert client.post("/v1/sessions/"+s["session_id"]+"/tickets",headers=headers).status_code==403

def test_duplicate_ledger_is_bounded_without_ending_the_session():
    s=Session()
    for n in range(SEEN_LIMIT+10):
        s.remember(str(n))
    assert len(s.seen)==SEEN_LIMIT and "0" not in s.seen and str(SEEN_LIMIT+9) in s.seen

def test_conversation_history_keeps_answers_and_explanations(client,monkeypatch):
    from app import model as provider
    from fixture_api import FixtureModel
    monkeypatch.setattr(provider,"model",FixtureModel())
    headers={"origin":ORIGIN,"authorization":"Bearer local-test"}
    s=client.post("/v1/sessions",headers=headers).json()
    path="/v1/sessions/"+s["session_id"]
    first,second=uuid4().hex,uuid4().hex
    with client.websocket_connect("ws://localhost"+path+"/events",headers={"origin":ORIGIN}) as ws:
        ws.send_json({"ticket":s["ticket"]})
        ws.send_json(envelope(s["session_id"],first,"resume",{"after":0}))
        ws.send_json(envelope(s["session_id"],first,"turn.submit",{"text":"solve the linked examples","context":"","source":"","mode":"solve","evidence":""}))
        kinds=[]
        while "turn.done" not in kinds:
            kinds.append(ws.receive_json()["type"])
        assert kinds[-3:]==["artifact.ready","run.requested","turn.done"]
        ws.send_json(envelope(s["session_id"],second,"turn.submit",{"text":"why recursion?","context":"","source":"","mode":"explain","evidence":""}))
        while ws.receive_json()["type"]!="turn.done":pass
    history=list(registry[s["session_id"]].history)
    labels=[next(iter(item)) for item in history]
    assert labels==["learner","assistant","code","learner","explanation"]
    graph=registry[s["session_id"]].graph
    assert graph.checkpointer.get_tuple({"configurable":{"thread_id":first}}) is None
