from hashlib import sha256
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from langchain_core.tools import tool


class Artifact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(max_length=60000)
    language: Literal["python", "unsupported", "text"]
    source: str = Field(max_length=65536)
    remember: list[str] = Field(default_factory=list)

    @field_validator("remember", mode="before")
    @classmethod
    def clip_memory(cls, value):
        # Memory suggestions are optional and must never fail an otherwise valid answer.
        if not isinstance(value, list):
            return []
        return [str(item).strip()[:300] for item in value if str(item).strip()][:3]

    @model_validator(mode="after")
    def valid_source(self):
        if len(self.source.encode()) > 65536 or (self.language == "python" and not self.source.strip()):
            raise ValueError("Invalid Python artifact")
        return self


@tool
def make_artifact(source: str) -> dict:
    """Describe a Python editor artifact without running its contents."""
    return {"language": "python", "source": source, "digest": sha256(source.encode()).hexdigest()}
