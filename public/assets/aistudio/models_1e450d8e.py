from typing import Any, Literal
from uuid import UUID
from pydantic import BaseModel, Field


class Job(BaseModel):
    kind: Literal["task", "radar"]
    id: UUID
    user_id: UUID


class WakeRequest(BaseModel):
    jobs: list[Job] = Field(max_length=100)


class WakeResponse(BaseModel):
    accepted: int
    rejected: int


class ChatRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=255)
    text: str = Field(min_length=1, max_length=8000)
    channel: Literal["android", "whatsapp", "web"] = "android"
    modality: Literal["text", "voice", "image", "pdf", "other"] = "text"


class ChatResponse(BaseModel):
    reply: str
    conversation_id: str
    task_id: str | None = None
    task_status: str | None = None


class AgentCreateRequest(BaseModel):
    user_id: str = "demo-user"
    kind: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=1, max_length=120)
    instructions: str = ""
    permissions: dict[str, Any] = Field(default_factory=dict)


class RadarCreateRequest(BaseModel):
    user_id: str = "demo-user"
    kind: str = Field(min_length=1, max_length=64)
    target: dict[str, Any] = Field(default_factory=dict)
    trigger_rule: dict[str, Any] = Field(default_factory=dict)
    cadence_cron: str = "*/5 * * * *"
