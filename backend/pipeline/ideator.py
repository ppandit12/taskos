"""Stage 2 - ideate 15-20 candidate feature tasks (feature/behaviour changes only)."""

from __future__ import annotations

from typing import Any

from backend.core.config import settings
from backend.core.database import Candidate, db, new_id
from backend.core.events import bus
from backend.pipeline.analyzer import context_digest
from backend.pipeline.context import RunContext, StageFailed
from backend.services.llm_gateway import LLMGateway

REQUIRED_KEYS = {"title", "category", "behaviour_change", "acceptance_criteria"}


def ideate(ctx: RunContext, gateway: LLMGateway | None = None) -> list[dict[str, Any]]:
    gateway = gateway or LLMGateway()
    context = ctx.load_json("repo_context.json")
    count = int(ctx.opt("candidate_pool", 18))
    later = "\n".join(f"- {s}" for s in context["later_commit_subjects"]) or "(none)"
    later += "\n\nChangelog on upstream main:\n" + context["changelog_head_on_main"][:6000]
    data, res = gateway.complete_json(
        "ideate.v1", model=ctx.opt("model_ideation", settings.model_fast), run_id=ctx.run_id, purpose="ideate",
        repo=context["repository"], source_dir=context["source_dir"], base_commit=context["base_commit"],
        digest=context_digest(context), changelog_base=context["changelog_head_at_base"][:8000],
        later_changes=later, families=ctx.adapter.feature_families, count=count,
    )
    if not isinstance(data, list):
        raise StageFailed("Ideation did not return a JSON array.")
    ideas = [d for d in data if isinstance(d, dict) and REQUIRED_KEYS <= d.keys()]
    if len(ideas) < 6:
        raise StageFailed(f"Ideation returned only {len(ideas)} usable candidates.")
    with db() as s:
        for i, d in enumerate(ideas, 1):
            cid = new_id("cand")
            d["id"] = cid
            s.add(Candidate(
                id=cid, run_id=ctx.run_id, ordinal=i, title=str(d["title"])[:200], category=str(d.get("category", "")),
                behaviour=str(d.get("behaviour_change", "")), data=d, files_touched=list(d.get("likely_files", [])),
                source_issue=None,
            ))
    ctx.save_json("candidates/ideas.json", ideas)
    bus.emit(ctx.run_id, "candidate.ideated", f"{len(ideas)} candidate ideas generated",
             stage="ideate", payload={"count": len(ideas), "cost_usd": res.cost_usd})
    return ideas
