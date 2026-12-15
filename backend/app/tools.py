import re
from hashlib import sha256
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from langchain_core.tools import tool

KINDS = ("sample", "normal", "edge", "stress")
MAX_CASES = 8


def text(value, limit: int) -> str:
    """Models sometimes send lines as a list; keep the exact text, clipped."""
    if isinstance(value, list):
        value = "\n".join(str(item) for item in value)
    return ("" if value is None else str(value))[:limit]


class Case(BaseModel):
    """One test case the learner can load into the Input box or run with Run all cases."""
    model_config = ConfigDict(extra="forbid")
    name: str = Field(max_length=80)
    kind: Literal["sample", "normal", "edge", "stress"]
    input: str = Field(max_length=4000)
    expected: str = Field(max_length=4000)
    why: str = Field(max_length=300)


class TopicTag(BaseModel):
    """What a turn is about, for the learner's study log: a plan topic id, or a short name."""
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default="", max_length=40)
    name: str = Field(default="", max_length=80)
    subject: str = Field(default="", max_length=60)


class Flashcard(BaseModel):
    model_config = ConfigDict(extra="ignore")
    front: str = Field(max_length=300)
    back: str = Field(max_length=600)


class Artifact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(max_length=60000)
    language: Literal["python", "unsupported", "text"]
    source: str = Field(max_length=65536)
    title: str = Field(default="", max_length=60)
    tests: list[Case] = Field(default_factory=list)
    topic: TopicTag = Field(default_factory=TopicTag)
    flashcards: list[Flashcard] = Field(default_factory=list)
    remember: list[str] = Field(default_factory=list)

    @field_validator("topic", mode="before")
    @classmethod
    def clip_topic(cls, value):
        if not isinstance(value, dict):
            return {"name": text(value, 80).strip()} if isinstance(value, str) else {}
        clean = {key: " ".join(text(value.get(key), 200).split())[:limit] for key, limit in (("id", 40), ("name", 80), ("subject", 60))}
        if not re.fullmatch(r"[A-Za-z0-9]{0,40}", clean["id"]):
            clean["id"] = ""
        return clean

    @field_validator("flashcards", mode="before")
    @classmethod
    def clip_flashcards(cls, value):
        if not isinstance(value, list):
            return []
        cards = [{"front": text(item.get("front"), 300).strip(), "back": text(item.get("back"), 600).strip()}
                 for item in value if isinstance(item, dict)]
        return [card for card in cards if card["front"] and card["back"]][:3]

    def study_signal(self) -> dict | None:
        """The study.signal payload, or None when the answer names no topic and no flashcards."""
        if not (self.topic.id or self.topic.name or self.flashcards):
            return None
        return {"topic": self.topic.model_dump(), "flashcards": [card.model_dump() for card in self.flashcards]}

    @field_validator("remember", mode="before")
    @classmethod
    def clip_memory(cls, value):
        # Memory suggestions are optional and must never fail an otherwise valid answer.
        if not isinstance(value, list):
            return []
        return [str(item).strip()[:300] for item in value if str(item).strip()][:3]

    @field_validator("title", mode="before")
    @classmethod
    def clip_title(cls, value):
        return " ".join(text(value, 200).split())[:60]

    @field_validator("tests", mode="before")
    @classmethod
    def clip_tests(cls, value):
        # Test cases are teaching aids: clip or drop odd entries instead of failing the answer.
        if not isinstance(value, list):
            return []
        cases = []
        for item in value:
            if not isinstance(item, dict) or len(cases) == MAX_CASES:
                continue
            kind = str(item.get("kind", "normal")).strip().lower()
            cases.append({
                "name": " ".join(text(item.get("name") or f"Case {len(cases) + 1}", 200).split())[:80],
                "kind": kind if kind in KINDS else "normal",
                "input": text(item.get("input"), 4000),
                "expected": text(item.get("expected"), 4000),
                "why": text(item.get("why"), 300),
            })
        return cases

    @model_validator(mode="after")
    def valid_source(self):
        if len(self.source.encode()) > 65536 or (self.language == "python" and not self.source.strip()):
            raise ValueError("Invalid Python artifact")
        if self.language != "python":
            self.tests = []
        return self


@tool
def make_artifact(source: str, title: str = "", tests: list[dict] | None = None) -> dict:
    """Describe a Python editor artifact (with its test cases) without running its contents."""
    return {"language": "python", "source": source, "digest": sha256(source.encode()).hexdigest(),
            "title": title, "tests": tests or []}
