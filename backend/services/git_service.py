"""Git operations with argument arrays only (no shell interpolation) and strict
validation of refs and paths (blueprint §9.2)."""

from __future__ import annotations

import re
import shutil
import subprocess
from pathlib import Path

SHA_RE = re.compile(r"^[0-9a-f]{40}$")
REF_RE = re.compile(r"^[A-Za-z0-9._/\-]{1,100}$")


class GitError(RuntimeError):
    pass


def git(*args: str, cwd: Path | None = None, check: bool = True, input: str | None = None) -> str:
    proc = subprocess.run(
        ["git", *args], cwd=str(cwd) if cwd else None, capture_output=True, text=True,
        encoding="utf-8", errors="replace", input=input,
    )
    if check and proc.returncode != 0:
        raise GitError(f"git {' '.join(args)} failed: {proc.stderr.strip()[:500]}")
    return proc.stdout


def validate_ref(ref: str) -> str:
    if not REF_RE.match(ref) or ".." in ref or ref.startswith("-"):
        raise GitError(f"Invalid git ref: {ref!r}")
    return ref


def ensure_mirror(url: str, dest: Path) -> Path:
    """Clone (or fetch) the approved repository into the TaskOS workspace."""
    if not (dest / ".git").exists():
        dest.parent.mkdir(parents=True, exist_ok=True)
        # autocrlf off: Windows hosts with core.autocrlf=true would otherwise check out CRLF files
        # and produce patches that do not apply inside the Linux task container.
        git("clone", "--quiet", "--no-checkout", "-c", "core.autocrlf=false", "-c", "core.eol=lf", url, str(dest))
    else:
        git("fetch", "--quiet", "--tags", "origin", cwd=dest)
    git("config", "core.autocrlf", "false", cwd=dest)
    git("config", "core.eol", "lf", cwd=dest)
    return dest


def resolve_sha(repo: Path, ref: str) -> str:
    validate_ref(ref)
    for candidate in (f"{ref}^{{commit}}", f"origin/{ref}^{{commit}}"):
        out = git("rev-parse", "--verify", "--quiet", candidate, cwd=repo, check=False).strip()
        if SHA_RE.match(out):
            return out
    raise GitError(f"Could not resolve ref {ref!r} to a commit.")


def commit_info(repo: Path, sha: str) -> dict[str, str]:
    out = git("show", "-s", "--format=%H%n%cI%n%s", sha, cwd=repo).splitlines()
    tags = git("tag", "--points-at", sha, cwd=repo).split()
    return {"sha": out[0], "date": out[1], "subject": out[2], "tags": ",".join(tags)}


def make_worktree(repo: Path, sha: str, dest: Path) -> Path:
    """Detached, clean worktree at an exact SHA."""
    if not SHA_RE.match(sha):
        raise GitError("make_worktree requires a full 40-char SHA")
    if dest.exists():
        if (dest / ".git").exists() and git("rev-parse", "HEAD", cwd=dest).strip() == sha:
            reset_clean(dest)
            return dest
        shutil.rmtree(dest, ignore_errors=True)
        git("worktree", "prune", cwd=repo, check=False)
    dest.parent.mkdir(parents=True, exist_ok=True)
    git("worktree", "add", "--detach", "--force", str(dest), sha, cwd=repo)
    return dest


def reset_clean(worktree: Path) -> None:
    git("reset", "--quiet", cwd=worktree)  # drop intent-to-add entries from diff()
    git("checkout", "--quiet", "--force", "HEAD", "--", ".", cwd=worktree)
    git("clean", "-fdxq", cwd=worktree)


def is_clean(worktree: Path) -> bool:
    return git("status", "--porcelain", cwd=worktree).strip() == ""


def diff(worktree: Path, paths: list[str] | None = None) -> str:
    git("add", "-N", ".", cwd=worktree)  # include new files in the diff
    return git("diff", "--no-color", "--binary", "HEAD", "--", *(paths or []), cwd=worktree)


def apply_check(worktree: Path, patch_text: str) -> tuple[bool, str]:
    proc = subprocess.run(["git", "apply", "--check", "-"], cwd=str(worktree), input=patch_text,
                          capture_output=True, text=True, encoding="utf-8")
    return proc.returncode == 0, proc.stderr


def apply(worktree: Path, patch_text: str) -> None:
    git("apply", "--whitespace=nowarn", "-", cwd=worktree, input=patch_text)


def later_history(repo: Path, sha: str, branch: str = "origin/main", limit: int = 400) -> list[dict[str, str]]:
    """Commits after the base on upstream main (for upstream-leak checks)."""
    out = git("log", f"--max-count={limit}", "--format=%H%x1f%cI%x1f%s%x1f%b%x1e", f"{sha}..{branch}",
              cwd=repo, check=False)
    rows = []
    for rec in out.split("\x1e"):
        parts = rec.strip().split("\x1f")
        if len(parts) >= 3:
            rows.append({"sha": parts[0], "date": parts[1], "subject": parts[2],
                         "body": parts[3] if len(parts) > 3 else ""})
    return rows


def show_file(repo: Path, rev: str, path: str) -> str:
    return git("show", f"{rev}:{path}", cwd=repo, check=False)


def later_diff_text(repo: Path, sha: str, branch: str = "origin/main", paths: list[str] | None = None) -> str:
    return git("diff", "--no-color", f"{sha}..{branch}", "--", *(paths or []), cwd=repo, check=False)


def safe_relpath(path: str) -> str:
    p = Path(path)
    if p.is_absolute() or ".." in p.parts or path.startswith(("/", "\\")):
        raise GitError(f"Unsafe path from model output: {path!r}")
    return p.as_posix()
