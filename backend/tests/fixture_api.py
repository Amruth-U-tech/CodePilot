"""Test-only dependency injection for browser tests. Excluded from the production image."""
import json
import os
from pathlib import Path

from langchain_core.runnables import RunnableLambda
from app import model as provider
from app.prompts import GENERATE, GUIDE, PLAN, QUIZ
from app.main import app

class FixtureModel:
    def __init__(self):
        self.generate=RunnableLambda(self.respond)
        self.seen=[]
        self.explained=[]

    def respond(self,item):
        samples=json.loads((Path(__file__).parent/"fixtures/turns.json").read_text(encoding="utf-8"))
        data=item["data"]
        if item.get("instruction") in (PLAN,QUIZ,GUIDE):
            return self.planner(item["instruction"],data,samples)
        if "format_error" in data:
            return json.dumps(samples["standard"])
        self.seen.append(data)
        text=data["text"]
        key=("repair" if "previous" in data else "error" if "failure" in text else "linked" if "linked" in text
             else "fenced" if "fenced" in text else "malformed" if "malformed" in text
             else "remember" if "remember" in text else "visual" if "diagram" in text
             else "cases" if "test cases" in text else "study" if "study log" in text else "standard")
        sample=samples[key]
        if key=="study":
            # Like the real model: name the plan's topic id when the learner's plan lists it.
            listed=[t for t in (data.get("learner_plan") or {}).get("topics",[]) if t["title"].lower()==sample["topic"]["name"].lower()]
            sample={**sample,"topic":{**sample["topic"],"id":listed[0]["id"] if listed else ""}}
        return sample if isinstance(sample,str) else json.dumps(sample)

    def planner(self,instruction,data,samples):
        self.seen.append(data)
        if "format_error" not in data and "malformed" in str(data.get("goal","")):
            return "not json"
        if instruction==PLAN:
            return json.dumps(samples["plan"])
        if instruction==QUIZ:
            return json.dumps({"questions":[{"topic":t["title"],"question":f"Which statement about {t['title']} is right?",
                "choices":["The correct idea","A common mistake","An unrelated fact","A misleading edge case"],"answer":0,
                "explain":f"The first choice states the key idea of {t['title']}."} for t in data["topics"] for _ in range(data["count"])]})
        return json.dumps({"summary":"### Key ideas\n- "+data["topic"]+" from your notes (Source: notes)","questions":["What is "+data["topic"]+"?"]})

    async def stream(self,instruction,data):
        if instruction==GENERATE:
            # Deliver the reply in small pieces so the agent's incremental parsing is exercised.
            reply=self.respond({"data":data})
            for start in range(0,len(reply),7):
                yield reply[start:start+7]
            return
        self.explained.append(data)
        recorded=data.get("observed") or data.get("evidence")
        yield "Observed output: " + (json.dumps(recorded,ensure_ascii=False)[:1000] if recorded else "explanation only")

def fixture_app():
    os.environ["CODEPILOT_PAIRING_SECRET"]="browser-test-only"
    provider.model=FixtureModel()
    return app
