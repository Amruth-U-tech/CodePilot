"""Planner AI: a study roadmap, a revision quiz and a topic guide, each as validated JSON.

The models clip or drop odd entries instead of failing; a reply that still does not fit gets
one repair retry, like chat answers. Learner text (syllabus, notes, sources) is untrusted.
"""
from datetime import date, timedelta
from typing import Literal

from langchain_core.utils.json import parse_json_markdown
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from . import model as provider
from .agent import json_text
from .tools import text

IMAGE = r"^(data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2})?$"
DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]


def clip(value, limit: int) -> str:
    return " ".join(text(value, limit * 2).split())[:limit]


# Requests --------------------------------------------------------------------------------
class PlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    goal: str = Field(min_length=1, max_length=200)
    deadline: str = Field(default="", pattern=r"^(\d{4}-\d{2}-\d{2})?$")
    hours_per_day: float = Field(ge=0.25, le=16)
    study_days: list[int] = Field(default_factory=lambda: list(range(7)), max_length=7)
    level: Literal["beginner", "intermediate", "advanced"] = "beginner"
    syllabus: str = Field(default="", max_length=20000)
    image: str = Field(default="", max_length=1_400_000, pattern=IMAGE)

    @field_validator("study_days")
    @classmethod
    def valid_days(cls, value):
        if any(day not in range(7) for day in value) or len(set(value)) != len(value):
            raise ValueError("study_days holds distinct weekday numbers 0-6")
        return sorted(value) or list(range(7))

    def prompt_data(self, today: date) -> dict:
        """What the model sees: the request plus the study time actually available."""
        available = 0
        end = None
        if self.deadline:
            try:
                end = date.fromisoformat(self.deadline)
            except ValueError:
                end = None
        if end and end >= today:
            days = sum(1 for n in range((end - today).days + 1) if (today + timedelta(n)).isoweekday() % 7 in self.study_days)
            available = round(days * self.hours_per_day * 60)
        data = {"goal": self.goal, "deadline": self.deadline, "today": today.isoformat(),
                "study_days": [DAY_NAMES[d] for d in self.study_days], "hours_per_day": self.hours_per_day,
                "available_minutes": available, "level": self.level, "syllabus": self.syllabus}
        if self.image:
            data["image"] = self.image
        return data


class QuizTopic(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: str = Field(min_length=1, max_length=80)
    notes: str = Field(default="", max_length=2000)


class QuizRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topics: list[QuizTopic] = Field(min_length=1, max_length=5)
    count: int = Field(default=3, ge=1, le=5)


class GuideRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: str = Field(min_length=1, max_length=80)
    sources: str = Field(min_length=1, max_length=20000)


# Replies ---------------------------------------------------------------------------------
class PlanTopic(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    minutes: int = Field(ge=15, le=600)
    why: str = Field(default="", max_length=300)
    kind: Literal["learn", "practice", "project"] = "learn"


class PlanModule(BaseModel):
    title: str = Field(min_length=1, max_length=80)
    topics: list[PlanTopic] = Field(min_length=1, max_length=15)


class Roadmap(BaseModel):
    title: str = Field(default="", max_length=80)
    summary: str = Field(default="", max_length=2000)
    tips: list[str] = Field(default_factory=list, max_length=5)
    modules: list[PlanModule] = Field(min_length=1, max_length=12)

    @model_validator(mode="before")
    @classmethod
    def tidy(cls, value):
        if not isinstance(value, dict):
            return value
        modules = []
        for module in value.get("modules") or []:
            if not isinstance(module, dict):
                continue
            topics = []
            for topic in module.get("topics") or []:
                if not isinstance(topic, dict) or not clip(topic.get("title"), 80):
                    continue
                try:
                    minutes = round(float(topic.get("minutes") or 60))
                except (TypeError, ValueError):
                    minutes = 60
                kind = str(topic.get("kind", "learn")).lower()
                topics.append({"title": clip(topic.get("title"), 80), "minutes": max(15, min(600, minutes)),
                               "why": clip(topic.get("why"), 300), "kind": kind if kind in ("learn", "practice", "project") else "learn"})
            if topics:
                modules.append({"title": clip(module.get("title"), 80) or "Module", "topics": topics[:15]})
        tips = [clip(tip, 200) for tip in value.get("tips") or [] if clip(tip, 200)][:5]
        return {"title": clip(value.get("title"), 80), "summary": text(value.get("summary"), 2000),
                "tips": tips, "modules": modules[:12]}


class Question(BaseModel):
    topic: str = Field(max_length=80)
    question: str = Field(min_length=1, max_length=500)
    choices: list[str] = Field(min_length=2, max_length=6)
    answer: int = Field(ge=0)
    explain: str = Field(default="", max_length=800)

    @model_validator(mode="after")
    def answer_in_range(self):
        if self.answer >= len(self.choices):
            raise ValueError("answer must index a choice")
        return self


class Quiz(BaseModel):
    questions: list[Question] = Field(min_length=1, max_length=25)

    @model_validator(mode="before")
    @classmethod
    def tidy(cls, value):
        if not isinstance(value, dict):
            return value
        kept = []
        for item in value.get("questions") or []:
            if not isinstance(item, dict):
                continue
            choices = [text(choice, 200) for choice in item.get("choices") or [] if text(choice, 200).strip()][:6]
            try:
                answer = int(item.get("answer"))
            except (TypeError, ValueError):
                continue
            if 2 <= len(choices) and 0 <= answer < len(choices) and text(item.get("question"), 500).strip():
                kept.append({"topic": clip(item.get("topic"), 80), "question": text(item.get("question"), 500),
                             "choices": choices, "answer": answer, "explain": text(item.get("explain"), 800)})
        return {"questions": kept[:25]}


class Guide(BaseModel):
    summary: str = Field(min_length=1, max_length=6000)
    questions: list[str] = Field(default_factory=list, max_length=5)

    @model_validator(mode="before")
    @classmethod
    def tidy(cls, value):
        if not isinstance(value, dict):
            return value
        return {"summary": text(value.get("summary"), 6000),
                "questions": [text(q, 300) for q in value.get("questions") or [] if text(q, 300).strip()][:5]}


def parse(raw: str, model: type[BaseModel]):
    return model.model_validate(parse_json_markdown(json_text(raw)))


async def ask(instruction: str, data: dict, model: type[BaseModel]):
    """One JSON reply from the provider chain, with a single repair retry."""
    raw = await provider.model.generate.ainvoke({"instruction": instruction, "data": data})
    try:
        return parse(raw, model)
    except Exception as error:
        retry = {**data, "format_error": "The previous reply did not match the required JSON: " + str(error)[:300]}
        return parse(await provider.model.generate.ainvoke({"instruction": instruction, "data": retry}), model)
