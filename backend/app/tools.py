from hashlib import sha256
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from langchain_core.tools import tool

class Artifact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    message: str = Field(max_length=16000)
    language: Literal["python", "unsupported", "text"]
    source: str = Field(max_length=65536)

    @model_validator(mode="after")
    def valid_source(self):
        if len(self.source.encode()) > 65536 or (self.language == "python" and not self.source.strip()):
            raise ValueError("Invalid Python artifact")
        return self

@tool
def make_artifact(source: str) -> dict:
    """Describe a Python editor artifact without running its contents."""
    return {"language": "python", "source": source, "digest": sha256(source.encode()).hexdigest()}
