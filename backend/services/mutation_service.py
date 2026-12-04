"""Mutation testing for generated feature tests (TaskOS quality gate, target >= 80%).

Mutants are created on the host by *parsing* (ast) the reference-solution version of each
changed source file and mutating only nodes on lines the solution added. Nothing is executed
on the host. The mutants are then executed inside the task container by
templates/mutation_runner.py, which runs the feature tests against each one.
A mutant is "killed" if at least one feature test fails (or the run errors / times out).
"""

from __future__ import annotations

import ast
import copy
import hashlib
import random
import re
from dataclasses import asdict, dataclass
from pathlib import Path

CMP_SWAP = {ast.Eq: ast.NotEq, ast.NotEq: ast.Eq, ast.Lt: ast.LtE, ast.LtE: ast.Lt, ast.Gt: ast.GtE,
            ast.GtE: ast.Gt, ast.In: ast.NotIn, ast.NotIn: ast.In, ast.Is: ast.IsNot, ast.IsNot: ast.Is}
BIN_SWAP = {ast.Add: ast.Sub, ast.Sub: ast.Add, ast.Mult: ast.FloorDiv, ast.FloorDiv: ast.Mult,
            ast.Mod: ast.FloorDiv, ast.Div: ast.Mult}


@dataclass
class Mutant:
    id: str
    path: str  # repo-relative
    line: int
    operator: str
    original: str
    mutated: str
    content: str  # full mutated file


def added_lines_from_patch(patch: str) -> dict[str, set[int]]:
    """Map file -> set of line numbers (in the new file) added by the patch."""
    result: dict[str, set[int]] = {}
    current = None
    new_line = 0
    for line in patch.splitlines():
        if line.startswith("+++ "):
            path = line[4:].strip()
            current = path[2:] if path.startswith("b/") else (None if path == "/dev/null" else path)
            if current:
                result.setdefault(current, set())
        elif line.startswith("@@"):
            m = re.search(r"\+(\d+)(?:,(\d+))?", line)
            new_line = int(m.group(1)) if m else 0
        elif current is None:
            continue
        elif line.startswith("+") and not line.startswith("+++"):
            result[current].add(new_line)
            new_line += 1
        elif line.startswith("-") and not line.startswith("---"):
            pass
        elif line.startswith("\\"):
            pass
        else:
            new_line += 1
    return {k: v for k, v in result.items() if v}


class _Mutator(ast.NodeTransformer):
    """Applies exactly one mutation, to the node at index `target` of the candidates."""

    def __init__(self, lines: set[int], target: int | None):
        self.lines = lines
        self.target = target
        self.count = 0
        self.applied: tuple[str, ast.AST, ast.AST] | None = None

    def _hit(self, node: ast.AST) -> bool:
        if getattr(node, "lineno", None) not in self.lines:
            return False
        idx = self.count
        self.count += 1
        return idx == self.target

    def visit_Compare(self, node):
        self.generic_visit(node)
        if node.ops and type(node.ops[0]) in CMP_SWAP and self._hit(node):
            new = copy.deepcopy(node)
            new.ops[0] = CMP_SWAP[type(node.ops[0])]()
            self.applied = ("compare_op", node, new)
            return new
        return node

    def visit_BinOp(self, node):
        self.generic_visit(node)
        if type(node.op) in BIN_SWAP and self._hit(node):
            new = copy.deepcopy(node)
            new.op = BIN_SWAP[type(node.op)]()
            self.applied = ("binary_op", node, new)
            return new
        return node

    def visit_BoolOp(self, node):
        self.generic_visit(node)
        if self._hit(node):
            new = copy.deepcopy(node)
            new.op = ast.Or() if isinstance(node.op, ast.And) else ast.And()
            self.applied = ("bool_op", node, new)
            return new
        return node

    def visit_UnaryOp(self, node):
        self.generic_visit(node)
        if isinstance(node.op, ast.Not) and self._hit(node):
            self.applied = ("remove_not", node, node.operand)
            return node.operand
        return node

    def visit_Constant(self, node):
        if isinstance(node.value, bool):
            if self._hit(node):
                new = ast.Constant(value=not node.value)
                self.applied = ("bool_const", node, new)
                return new
        elif isinstance(node.value, int) and self._hit(node):
            new = ast.Constant(value=node.value + 1)
            self.applied = ("int_const", node, new)
            return new
        return node

    def visit_Return(self, node):
        self.generic_visit(node)
        if node.value is not None and not (isinstance(node.value, ast.Constant) and node.value.value is None) \
                and self._hit(node):
            new = ast.Return(value=ast.Constant(value=None))
            self.applied = ("return_none", node, new)
            return new
        return node

    def visit_If(self, node):
        self.generic_visit(node)
        if self._hit(node):
            new = copy.deepcopy(node)
            new.test = ast.UnaryOp(op=ast.Not(), operand=node.test)
            self.applied = ("negate_if", node, new)
            return new
        return node


def _splice(source: str, old: ast.AST, new_src: str) -> str:
    lines = source.splitlines(keepends=True)
    start = sum(len(l) for l in lines[: old.lineno - 1]) + _col(lines[old.lineno - 1], old.col_offset)
    end = sum(len(l) for l in lines[: old.end_lineno - 1]) + _col(lines[old.end_lineno - 1], old.end_col_offset)
    return source[:start] + new_src + source[end:]


def _col(line: str, byte_offset: int) -> int:
    return len(line.encode("utf-8")[:byte_offset].decode("utf-8", errors="ignore"))


def generate_mutants(repo_root: Path, patch: str, limit: int = 30, seed: int = 7) -> list[Mutant]:
    mutants: list[Mutant] = []
    for rel, lines in added_lines_from_patch(patch).items():
        if not rel.endswith(".py") or "/tests/" in f"/{rel}" or Path(rel).name.startswith("test_"):
            continue
        path = repo_root / rel
        if not path.exists():
            continue
        source = path.read_text(encoding="utf-8")
        try:
            tree = ast.parse(source)
        except SyntaxError:
            continue
        counter = _Mutator(lines, target=None)
        counter.visit(copy.deepcopy(tree))
        for i in range(counter.count):
            m = _Mutator(lines, target=i)
            m.visit(copy.deepcopy(tree))
            if not m.applied:
                continue
            op, old, new = m.applied
            if op == "negate_if":  # replace only the condition expression to keep the splice small
                old_node, new_src = old.test, ast.unparse(new.test)
            elif op == "return_none":
                old_node, new_src = old, "return None"
            else:
                old_node, new_src = old, ast.unparse(new)
            original = ast.get_source_segment(source, old_node) or ""
            try:
                mutated_text = _splice(source, old_node, new_src)
                compile(mutated_text, rel, "exec")  # syntax check only (no execution)
            except Exception:
                continue
            if mutated_text == source:
                continue
            mid = hashlib.sha1(f"{rel}:{i}:{op}".encode()).hexdigest()[:10]
            mutants.append(Mutant(mid, rel, old_node.lineno, op, original.strip()[:200], new_src[:200], mutated_text))
    rng = random.Random(seed)
    if len(mutants) > limit:
        mutants = rng.sample(mutants, limit)
    return sorted(mutants, key=lambda m: (m.path, m.line, m.operator))


def mutants_manifest(mutants: list[Mutant]) -> list[dict]:
    return [asdict(m) for m in mutants]
