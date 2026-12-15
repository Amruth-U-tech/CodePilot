import asyncio
import json
import os
import pytest
from langgraph.types import Command
from app import model as provider
from app.agent import build_graph, ONLY_PYTHON
from app.prompts import GENERATE
from app.tools import Artifact
from fixture_api import FixtureModel

def run_scenario(mode,text,status=None):
    async def scenario():
        graph=build_graph()
        events=[]
        async def emit(kind,p):events.append((kind,p))
        config={"configurable":{"thread_id":"one","emit":emit}}
        state=await graph.ainvoke({"prompt":{"mode":mode,"text":text},"repaired":False},config)
        if status:
            result={"status":status,"stdout":"recorded text","revision":1}
            state=await graph.ainvoke(Command(resume=result),config)
            if state.get("__interrupt__"):
                await graph.ainvoke(Command(resume=result),config)
        return events
    return asyncio.run(scenario())

@pytest.mark.parametrize("mode,text,count",[("explain","What is recursion?",0),("solve","run Java code",0),("solve","write a linked list solution",1)])
def test_routing(monkeypatch,mode,text,count):
    monkeypatch.setattr(provider,"model",FixtureModel())
    events=run_scenario(mode,text)
    assert sum(k=="artifact.ready" for k,p in events)==count
    if text=="run Java code":assert events==[("assistant.delta",{"text":ONLY_PYTHON})]

def test_only_one_proposed_repair(monkeypatch):
    monkeypatch.setattr(provider,"model",FixtureModel())
    events=run_scenario("solve","generate failure","python_error")
    assert sum(k=="artifact.ready" for k,p in events)==2
    assert any("recorded text" in p.get("text","") for _,p in events)
    answers=[p["text"] for k,p in events if k=="assistant.delta"]
    assert "".join(answers)=="Inspect this example and run it.\n\nThis revision fixes the division."

@pytest.mark.skipif(os.getenv("CODEPILOT_LIVE")!="1",reason="Explicit live provider smoke")
@pytest.mark.parametrize("name",["huggingface","gemini","openrouter"])
def test_live_provider_artifact(name):
    """Each configured provider must return a valid Python artifact on its own."""
    import time
    from app import model
    from app.agent import parse_artifact
    provider=next(p for p in model.providers() if p.name==name)
    if not provider.key():
        pytest.skip(provider.key_env+" not set")
    values=model.prompt_values(GENERATE,{"text":"Write a Python program that prints the sum of 19 and 23. Only print the number.","mode":"solve"})
    started=time.monotonic()
    raw=model.text_of(asyncio.run((model.PROMPT|model.chat_model(provider,False)).ainvoke(values)))
    print(f"{name} {provider.model}: {round((time.monotonic()-started)*1000)} ms")
    artifact=parse_artifact(raw)
    assert artifact.language=="python" and "19" in artifact.source and "23" in artifact.source

def test_fences_inside_the_message_survive_parsing_and_streaming(monkeypatch):
    # Regression: a ```mermaid block inside the JSON message used to be mistaken for the
    # reply's wrapper fence, breaking parsing and triggering a needless retry.
    fixture=FixtureModel()
    monkeypatch.setattr(provider,"model",fixture)
    events=run_scenario("solve","show it as a diagram")
    text="".join(p["text"] for k,p in events if k=="assistant.delta")
    assert "```mermaid" in text and text.endswith("```")
    assert "Here is a runnable Python example." not in text
    assert not any("format_error" in seen for seen in fixture.seen)
    from app.agent import parse_artifact
    wrapped='Sure:\n```json\n{"message":"a\\n```mermaid\\ngraph LR\\n```","language":"text","source":""}\n```'
    assert parse_artifact(wrapped).message.endswith("```")

KEYS=("HF_TOKEN","GEMINI_API_KEY","OPENROUTER_API_KEY")

def keys(monkeypatch,**present):
    for name in KEYS:
        monkeypatch.delenv(name,raising=False)
    for name,value in present.items():
        monkeypatch.setenv(name,value)

def test_provider_order_and_endpoints(monkeypatch):
    from app import model
    keys(monkeypatch,HF_TOKEN="hf_placeholder_a",GEMINI_API_KEY="gm_placeholder_b",OPENROUTER_API_KEY="or_placeholder_c")
    chain=model.configured()
    assert [p.name for p in chain]==["huggingface","gemini","openrouter"]
    assert [p.base_url for p in chain]==["https://router.huggingface.co/v1",
        "https://generativelanguage.googleapis.com/v1beta/openai/","https://openrouter.ai/api/v1"]
    for provider in chain:
        chat=model.chat_model(provider,True)
        assert chat.openai_api_base==provider.base_url and chat.model_name==provider.model
        assert chat.streaming and not chat.use_responses_api and chat.max_retries==0
        assert provider.key() not in repr(chat)
    keys(monkeypatch,OPENROUTER_API_KEY="or_only")
    assert [p.name for p in model.configured()]==["openrouter"]

def scripted(monkeypatch,outcomes):
    """Replace each provider's chat model: an Exception fails it, a string is its reply."""
    import httpx
    from langchain_core.language_models.fake_chat_models import FakeListChatModel
    from langchain_core.runnables import RunnableLambda
    from app import model
    def fake(provider,streaming):
        outcome=outcomes[provider.name]
        if isinstance(outcome,Exception):
            def fail(_):raise outcome
            return RunnableLambda(fail)
        return FakeListChatModel(responses=[outcome])
    monkeypatch.setattr(model,"chat_model",fake)
    return httpx.ConnectError("provider down")

def collect(stream):
    async def run():
        return "".join([chunk async for chunk in stream])
    return asyncio.run(run())

def test_falls_back_from_hugging_face_to_gemini(monkeypatch):
    from app import model
    keys(monkeypatch,HF_TOKEN="a",GEMINI_API_KEY="b",OPENROUTER_API_KEY="c")
    import httpx
    scripted(monkeypatch,{"huggingface":httpx.ConnectError("402 stand-in"),"gemini":"from gemini","openrouter":"from openrouter"})
    hosted=model.HostedModel()
    assert asyncio.run(hosted.generate.ainvoke({"instruction":"x","data":{}}))=="from gemini"
    assert hosted.last_provider=="gemini"
    assert collect(hosted.stream("x",{}))=="from gemini"

def test_falls_back_to_openrouter_then_reports_no_model(monkeypatch):
    from app import model
    import httpx
    keys(monkeypatch,HF_TOKEN="a",GEMINI_API_KEY="b",OPENROUTER_API_KEY="c")
    down=httpx.ConnectError("down")
    scripted(monkeypatch,{"huggingface":down,"gemini":TimeoutError(),"openrouter":"from openrouter"})
    assert collect(model.HostedModel().stream("x",{}))=="from openrouter"
    scripted(monkeypatch,{"huggingface":down,"gemini":down,"openrouter":down})
    with pytest.raises(model.NoModelAvailable):
        asyncio.run(model.HostedModel().generate.ainvoke({"instruction":"x","data":{}}))
    with pytest.raises(model.NoModelAvailable):
        collect(model.HostedModel().stream("x",{}))
    keys(monkeypatch)
    with pytest.raises(model.NoModelAvailable):
        collect(model.HostedModel().stream("x",{}))

def test_latex_backslashes_a_model_forgot_to_escape_still_parse():
    from app.agent import json_text, parse_artifact, repair_escapes
    raw = r'{"message": "Use $\frac{a}{b}$, \(x^2\), $\alpha \leq \beta$ and \[\sum_i i\] or \right.", "language": "text", "source": ""}'
    assert parse_artifact(raw).message == r"Use $\frac{a}{b}$, \(x^2\), $\alpha \leq \beta$ and \[\sum_i i\] or \right."
    valid = r'{"s": "line\nnext\t\"quoted\" \\ é \/ end\r\n"}'
    assert repair_escapes(valid) == valid
    import json
    assert json.loads(json_text(valid))["s"] == 'line\nnext\t"quoted" \\ é / end\r\n'
    assert repair_escapes("cut off at a backslash \\") == "cut off at a backslash \\"


def test_a_cut_off_stream_is_followed_by_the_full_answer_with_a_note(monkeypatch):
    import asyncio, json
    from app import agent
    from app.agent import build_graph
    full = {"message": "The complete explanation.", "language": "text", "source": ""}
    class Model:
        async def stream(self, instruction, data):
            yield '{"message": "A first dra'       # the stream ends early, mid-message
        class generate:
            @staticmethod
            async def ainvoke(item):
                return json.dumps(full)
    monkeypatch.setattr(agent.provider, "model", Model())
    said = []
    async def emit(kind, payload):
        said.append((kind, payload))
    graph = build_graph()
    asyncio.run(graph.ainvoke({"prompt": {"text": "explain", "context": "", "source": "", "mode": "solve", "evidence": ""},
                               "history": [], "memory": [], "repaired": False},
                              config={"configurable": {"thread_id": "t", "emit": emit}}))
    text = "".join(p["text"] for k, p in said if k == "assistant.delta")
    assert text.startswith("A first dra") and "_The reply above was incomplete. Here is the full answer:_" in text
    assert text.endswith("The complete explanation.")
    # When the full answer continues what was already shown, it simply continues.
    said.clear()
    full["message"] = "A first draft that is now complete."
    asyncio.run(build_graph().ainvoke({"prompt": {"text": "explain", "context": "", "source": "", "mode": "solve", "evidence": ""},
                                       "history": [], "memory": [], "repaired": False},
                                      config={"configurable": {"thread_id": "t2", "emit": emit}}))
    assert "".join(p["text"] for k, p in said if k == "assistant.delta") == "A first draft that is now complete."
