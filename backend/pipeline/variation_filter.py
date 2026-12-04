"""Stage 3 - variation filter: pick N substantively different, novel, testable candidates
plus ordered reserves; every decision is recorded with a reason (blueprint §5.3 / §8.5).

Deterministic screens (in order):
  1. bug-fix / refactor wording or is_bug_fix flag        -> reject
  2. network / credential / security scope                 -> reject
  3. untestable (fewer than 3 acceptance criteria)          -> reject
  4. novelty at base: needs >=1 new identifier/term that does not appear in the base source
  5. upstream leak: new identifiers appearing in *added* lines upstream after the base commit,
     or title keywords in later commit subjects / changelog  -> LLM judge confirms -> reject
  6. variation: greedy selection maximising category spread, rejecting candidates whose
     behaviour text (Jaccard) or symbols overlap an already-selected one.
The similarity score is a screening aid; the variation matrix is the human-readable proof.
"""

from __future__ import annotations

import re
from typing import Any

from backend.core.config import settings
from backend.core.database import Candidate, db
from backend.core.events import bus
from backend.pipeline.context import RunContext
from backend.services import git_service
from backend.services.llm_gateway import LLMGateway

BUGFIX_RE = re.compile(r"\b(fix(es|ed)?|bug|crash|regression|incorrect(ly)?|broken|refactor|typo)\b", re.I)
SCOPE_RE = re.compile(r"\b(network|http|https|url fetch|download|credential|password|token|api key|socket|ssh|encrypt)\b", re.I)
WORD_RE = re.compile(r"[A-Za-z_][A-Za-z0-9_]{2,}")
STOP = set("""the and for with that this from into when then than are not but can will must should shown
value values option options command commands click param params parameter parameters new default
string help text error message user users given each which their there using used use""".split())

SIM_THRESHOLD = 0.34


def _tokens(text: str) -> set[str]:
    return {w.lower() for w in WORD_RE.findall(text)} - STOP


def jaccard(a: set[str], b: set[str]) -> float:
    return len(a & b) / len(a | b) if a and b else 0.0


def _identifiers(c: dict[str, Any]) -> set[str]:
    """Identifier-like terms from new_api (parameter names, functions, attributes)."""
    out: set[str] = set()
    for item in c.get("new_api", []) or []:
        for w in re.findall(r"[A-Za-z_][A-Za-z0-9_]*", str(item)):
            if len(w) >= 3 and w.lower() not in STOP:
                out.add(w)
    return out


def _behaviour_text(c: dict[str, Any]) -> str:
    return " ".join([str(c.get("behaviour_change", "")), " ".join(map(str, c.get("acceptance_criteria", [])))])


def screen(ctx: RunContext, cands: list[dict[str, Any]], gateway: LLMGateway | None) -> list[dict[str, Any]]:
    src_text = "\n".join(p.read_text(encoding="utf-8") for p in (ctx.repo_dir / ctx.adapter.source_dir).rglob("*.py"))
    src_words = set(WORD_RE.findall(src_text))
    later = git_service.later_history(ctx.mirror_dir, ctx.base_commit or "HEAD")
    later_diff = git_service.later_diff_text(ctx.mirror_dir, ctx.base_commit or "HEAD")
    added_upstream = "\n".join(l for l in later_diff.splitlines() if l.startswith("+") and not l.startswith("+++"))
    main_changes = git_service.show_file(ctx.mirror_dir, "origin/main", ctx.adapter.changelog)
    base_changes = (ctx.repo_dir / ctx.adapter.changelog).read_text(encoding="utf-8") \
        if (ctx.repo_dir / ctx.adapter.changelog).exists() else ""
    new_changelog = "\n".join(l for l in main_changes.splitlines() if l not in set(base_changes.splitlines()))

    for c in cands:
        c["_checks"] = checks = {}
        text = f"{c.get('title', '')} {c.get('behaviour_change', '')} {c.get('user_problem', '')}"
        if c.get("is_bug_fix") or BUGFIX_RE.search(f"{c.get('title', '')} {c.get('behaviour_change', '')}"):
            c["_verdict"], c["_reason"] = "rejected", "looks like a bug fix / refactor (only features allowed)"
            continue
        if SCOPE_RE.search(text):
            c["_verdict"], c["_reason"] = "rejected", "requires network/credential/security scope"
            continue
        if len(c.get("acceptance_criteria", []) or []) < 3:
            c["_verdict"], c["_reason"] = "rejected", "untestable: fewer than 3 acceptance criteria"
            continue
        idents = _identifiers(c)
        novel = sorted(i for i in idents if i not in src_words)
        checks["identifiers"], checks["novel_identifiers"] = sorted(idents), novel
        # Soft signal only: names can legitimately exist elsewhere. The empirical existence check
        # is the precheck/NOP run (feature tests must fail on the untouched baseline).
        checks["novelty"] = "novel_identifiers" if novel else ("unverified" if idents else "no_api_terms")
        # upstream leak screen
        hits = []
        for ident in novel:
            if re.search(rf"\b{re.escape(ident)}\b", added_upstream):
                hits.append(f"identifier `{ident}` appears in code added upstream after base")
        title_kw = [w for w in _tokens(c.get("title", "")) if len(w) > 4]
        for commit in later:
            subj = commit["subject"].lower()
            if sum(1 for w in title_kw if w in subj) >= 2:
                hits.append(f"later commit {commit['sha'][:10]}: {commit['subject']}")
        for line in new_changelog.splitlines():
            if sum(1 for w in title_kw if w in line.lower()) >= 2 or any(f"`{n}`" in line for n in novel):
                hits.append(f"changelog on main: {line.strip()[:160]}")
        checks["upstream_hits"] = hits[:10]
        c["_upstream"] = {"verdict": "not_found", "hits": hits[:10], "later_commits_scanned": len(later)}
        if hits:
            verdict = "leaked"
            if gateway is not None:
                try:
                    data, _ = gateway.complete_json(
                        "upstream_judge.v1", model=settings.model_fast, run_id=ctx.run_id, purpose="upstream_judge",
                        candidate={k: c.get(k) for k in ("title", "behaviour_change", "new_api")},
                        evidence="\n".join(hits))
                    verdict = data.get("verdict", "leaked")
                    c["_upstream"]["judge"] = data
                except Exception as exc:  # keep conservative default
                    c["_upstream"]["judge_error"] = str(exc)
            c["_upstream"]["verdict"] = verdict
            if verdict == "leaked":
                c["_verdict"], c["_reason"] = "rejected", f"feature found upstream after base: {hits[0]}"
                continue
        c["_verdict"] = "eligible"
    return cands


def select(cands: list[dict[str, Any]], n: int) -> list[dict[str, Any]]:
    eligible = [c for c in cands if c.get("_verdict") == "eligible"]
    diff_rank = {"medium": 0, "hard": 1, "easy": 2}
    eligible.sort(key=lambda c: (c.get("_checks", {}).get("novelty") != "novel_identifiers",
                                 diff_rank.get(str(c.get("difficulty", "medium")), 1),
                                 -len(c.get("acceptance_criteria", []))))
    selected: list[dict[str, Any]] = []
    toks = {id(c): _tokens(_behaviour_text(c)) for c in eligible}
    syms = {id(c): {str(s).split(".")[0].lower() + "." + str(s).split(".")[-1].lower()
                    for s in c.get("likely_symbols", []) or []} for c in eligible}

    def conflict(c) -> str | None:
        for s in selected:
            sim = jaccard(toks[id(c)], toks[id(s)])
            if sim >= SIM_THRESHOLD:
                return f"overlaps behaviour of '{s['title']}' (similarity {sim:.2f})"
            if syms[id(c)] and syms[id(c)] & syms[id(s)] and set(map(str, c.get('new_api', []))) & set(map(str, s.get('new_api', []))):
                return f"same API/symbols as '{s['title']}'"
        return None

    # pass 1: one per category; pass 2: fill remaining slots
    for pass_no in (1, 2):
        for c in eligible:
            if len(selected) >= n or c in selected:
                continue
            if pass_no == 1 and any(s.get("category") == c.get("category") for s in selected):
                continue
            why = conflict(c)
            if why is None:
                selected.append(c)
    reserves = []
    for c in eligible:
        if c in selected:
            c["_verdict"], c["_reason"] = "selected", f"selected (slot {selected.index(c) + 1})"
            continue
        why = conflict(c)
        if why:
            c["_verdict"], c["_reason"] = "rejected", why
        else:
            c["_verdict"], c["_reason"] = "reserve", "eligible reserve"
            reserves.append(c)
    for c in cands:
        if c in selected or c in reserves:
            c["_max_similarity"] = max([jaccard(toks[id(c)], toks[id(s)]) for s in selected if s is not c] or [0.0])
    return selected


def variation_matrix(selected: list[dict[str, Any]]) -> dict[str, Any]:
    rows = []
    for c in selected:
        rows.append({
            "candidate_id": c["id"], "title": c["title"], "category": c.get("category"),
            "behaviour": c.get("behaviour_change"), "new_api": c.get("new_api", []),
            "acceptance_criteria": c.get("acceptance_criteria", []),
            "files": c.get("likely_files", []), "symbols": c.get("likely_symbols", []),
        })
    pairs = []
    for i, a in enumerate(selected):
        for b in selected[i + 1:]:
            pairs.append({
                "a": a["id"], "b": b["id"],
                "behaviour_similarity": round(jaccard(_tokens(_behaviour_text(a)), _tokens(_behaviour_text(b))), 3),
                "criteria_similarity": round(jaccard(_tokens(" ".join(map(str, a.get("acceptance_criteria", [])))),
                                                     _tokens(" ".join(map(str, b.get("acceptance_criteria", []))))), 3),
                "file_overlap": sorted(set(a.get("likely_files", [])) & set(b.get("likely_files", []))),
                "symbol_overlap": sorted(set(a.get("likely_symbols", [])) & set(b.get("likely_symbols", []))),
                "api_overlap": sorted(set(map(str, a.get("new_api", []))) & set(map(str, b.get("new_api", [])))),
            })
    return {"rows": rows, "pairs": pairs, "threshold": SIM_THRESHOLD,
            "note": "Similarity is a screening aid. Shared files are acceptable when behaviour, rules and API differ."}


def run_filter(ctx: RunContext, gateway: LLMGateway | None = None) -> dict[str, Any]:
    n = int(ctx.opt("n_tasks", 5))
    with db() as s:
        rows = s.query(Candidate).filter_by(run_id=ctx.run_id).order_by(Candidate.ordinal).all()
        cands = [dict(r.data, id=r.id) for r in rows]
    screen(ctx, cands, gateway)
    selected = select(cands, n)
    order = {c["id"]: i for i, c in enumerate(selected)}
    reserve_rank = 0
    with db() as s:
        for c in cands:
            row = s.get(Candidate, c["id"])
            row.filter_verdict = c.get("_verdict", "rejected")
            row.rejection_reason = c.get("_reason")
            scores = {"checks": c.get("_checks", {}), "upstream": c.get("_upstream", {}),
                      "max_similarity": c.get("_max_similarity")}
            if row.filter_verdict == "selected":
                scores["slot"] = order[c["id"]] + 1
            if row.filter_verdict == "reserve":
                reserve_rank += 1
                scores["reserve_rank"] = reserve_rank
            row.scores = scores
    matrix = variation_matrix(selected)
    ctx.save_json("candidates/variation_matrix.json", matrix)
    ctx.save_json("candidates/filter_decisions.json",
                  [{"id": c["id"], "title": c["title"], "verdict": c.get("_verdict"), "reason": c.get("_reason")} for c in cands])
    counts = {}
    for c in cands:
        counts[c.get("_verdict")] = counts.get(c.get("_verdict"), 0) + 1
    bus.emit(ctx.run_id, "candidate.filtered", f"Selected {len(selected)} of {len(cands)} candidates "
             f"({counts.get('reserve', 0)} reserves, {counts.get('rejected', 0)} rejected)",
             stage="filter", payload={"counts": counts})
    return {"selected": [c["id"] for c in selected], "counts": counts}
