"""Test-only dependency injection for browser tests. Excluded from the production image."""
import json
import os
from pathlib import Path

from langchain_core.runnables import RunnableLambda
from app import model as provider
from app.prompts import GENERATE
from app.main import app

class FixtureModel:
    def __init__(self):
        self.generate=RunnableLambda(self.respond)
        self.seen=[]
        self.explained=[]

    def respond(self,item):
        samples=json.loads((Path(__file__).parent/"fixtures/turns.json").read_text())
        data=item["data"]
        if "format_error" in data:
            return json.dumps(samples["standard"])
        self.seen.append(data)
        text=data["text"]
        key=("repair" if "previous" in data else "error" if "failure" in text else "linked" if "linked" in text
             else "fenced" if "fenced" in text else "malformed" if "malformed" in text
             else "remember" if "remember" in text else "visual" if "diagram" in text
             else "cases" if "test cases" in text else "standard")
        sample=samples[key]
        return sample if isinstance(sample,str) else json.dumps(sample)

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
