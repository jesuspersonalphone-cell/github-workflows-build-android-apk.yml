from __future__ import annotations
import json
import logging
from typing import Any

import httpx

from config import settings

log = logging.getLogger("digitwin.llm")

SYSTEM_PROMPT = """You are DigiTwin, a personal AI execution assistant.
Convert user instructions into structured execution plans.
Respond ONLY with valid JSON matching this schema:
{
  "reply": "Conversational response to the user",
  "create_task": null | {
    "title": "Short task title",
    "requires_approval": true | false,
    "run_immediately": true | false,
    "steps": [
      {"action": "echo" | "http_check" | "summarize_text" | "external_action", "input": {}}
    ]
  }
}
Rules:
- Set "requires_approval": true for consequential actions (sending messages/emails, payments, bookings, deletions).
- Set "requires_approval": false and "run_immediately": true for safe read/check/echo tasks.
- If the user is just chatting, set "create_task": null.
"""

CONSEQUENTIAL_KEYWORDS = ("send", "pay", "buy", "book", "purchase", "delete", "transfer", "email", "whatsapp")


def _heuristic_plan(user_text: str) -> dict[str, Any]:
    lower = user_text.lower()
    is_consequential = any(k in lower for k in CONSEQUENTIAL_KEYWORDS)

    if any(w in lower for w in ("task", "remind", "check", "monitor", "run", "test")) or is_consequential:
        requires_approval = is_consequential
        action = "external_action" if is_consequential else "echo"
        status_note = (
            "I created this task in `waiting_for_approval` status. Approve it in your dashboard before execution."
            if requires_approval
            else "I queued and executed this task for you."
        )
        return {
            "reply": f"Understood: '{user_text}'. {status_note}",
            "create_task": {
                "title": user_text[:80],
                "requires_approval": requires_approval,
                "run_immediately": not requires_approval,
                "steps": [{"action": action, "input": {"instruction": user_text}}],
            },
        }

    return {
        "reply": f"DigiTwin received: {user_text}. Ask me to create a task, monitor a URL/price, or draft an action requiring your approval.",
        "create_task": None,
    }


async def plan_and_reply(user_text: str, history: list[dict[str, str]]) -> dict[str, Any]:
    if not settings.openai_api_key:
        return _heuristic_plan(user_text)

    messages = [{"role": "system", "content": SYSTEM_PROMPT}] + history[-10:]
    try:
        async with httpx.AsyncClient(timeout=25.0) as client:
            resp = await client.post(
                f"{settings.openai_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.openai_api_key}"},
                json={
                    "model": settings.openai_model,
                    "messages": messages,
                    "response_format": {"type": "json_object"},
                    "temperature": 0.2,
                },
            )
            resp.raise_for_status()
            data = resp.json()
            raw_content = data["choices"][0]["message"]["content"]
            parsed = json.loads(raw_content)
            if "reply" not in parsed:
                parsed["reply"] = "Task processed."
            return parsed
    except Exception:
        log.exception("LLM call failed; falling back to heuristic planner")
        return _heuristic_plan(user_text)
