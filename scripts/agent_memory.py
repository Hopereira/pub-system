#!/usr/bin/env python3
"""Read-only bootstrap and single-writer closeout for shared operational memory."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md"
MANDATORY = (
    "AGENTS.md",
    "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md",
    "docs/current/STATUS_PROJETO.md",
    ".agents/README.md",
    ".agents/core/Agents.md",
)
START = "<!-- AUTO-SNAPSHOT-START -->"
END = "<!-- AUTO-SNAPSHOT-END -->"
APPEND = "<!-- APPEND-SESSIONS-BELOW -->"
RESULTS = {"PASS", "PARTIAL", "FAIL", "BLOCKED", "NO_GO"}
TEST_STATES = {"PASS", "FAIL", "BLOCKED", "NOT_RUN"}
SENSITIVE = re.compile(
    r"(?i)(sk-proj-[a-z0-9_-]{12,}|ghp_[a-z0-9]{20,}|"
    r"authorization\s*:\s*bearer\s+[a-z0-9._-]{16,}|"
    r"bearer\s+[a-z0-9._-]{24,}|"
    r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)"
)


def git(*args: str) -> str:
    result = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=False
    )
    return result.stdout.strip() if result.returncode == 0 else "UNAVAILABLE"


def inspect_content(content: str) -> list[str]:
    errors: list[str] = []
    for marker in (START, END, APPEND, "## Estado consolidado", "## Histórico de sessões"):
        count = content.count(marker)
        if count != 1:
            errors.append(f"Expected one {marker!r}, found {count}")
    if START in content and END in content and content.index(START) >= content.index(END):
        errors.append("Snapshot markers are out of order")
    if END in content and APPEND in content and content.index(END) >= content.index(APPEND):
        errors.append("History marker is before the snapshot end")
    if SENSITIVE.search(content):
        errors.append("Potential credential pattern in report; redact and review")
    return errors


def inspect() -> list[str]:
    errors = [f"Missing required document: {name}" for name in MANDATORY if not (ROOT / name).is_file()]
    if REPORT.is_file():
        errors.extend(inspect_content(REPORT.read_text(encoding="utf-8")))
    return errors


def start_session() -> int:
    errors = inspect()
    print("READ_MEMORY_FIRST:", "PASS" if not errors else "FAIL")
    for error in errors:
        print("ERROR:", error)
    print("Read the required documents before planning or editing:")
    for name in MANDATORY:
        print(" -", name)
    print("Baseline:")
    print(" branch:", git("branch", "--show-current"))
    print(" HEAD:", git("rev-parse", "HEAD"))
    print(" origin/main:", git("rev-parse", "origin/main"))
    print(" git status --short:\n", git("status", "--short") or "(clean)")
    return 1 if errors else 0


def clean_text(value: object, limit: int = 1200) -> str:
    if not isinstance(value, str):
        raise ValueError("Narrative fields must be strings")
    result = " ".join(value.strip().split())
    if not result or len(result) > limit:
        raise ValueError(f"Text must contain 1..{limit} characters")
    if SENSITIVE.search(result):
        raise ValueError("Potential credential pattern in input; redact before closeout")
    return result.replace("|", r"\|").replace("\x00", "")


def string_list(data: dict, key: str, *, required: bool = False) -> list[str]:
    values = data.get(key, [])
    if not isinstance(values, list) or (required and not values) or len(values) > 100:
        raise ValueError(f"{key} must be {'a non-empty ' if required else 'an '}array of at most 100 strings")
    return [clean_text(value) for value in values]


def validate(data: object) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Input must be a JSON object")
    allowed = {
        "session_id", "objective", "summary", "environment", "result", "release_status",
        "issues", "agents", "changes", "decisions", "risks", "evidence", "tests", "next_steps",
    }
    unknown = set(data) - allowed
    if unknown:
        raise ValueError("Unknown fields: " + ", ".join(sorted(unknown)))
    sid = data.get("session_id")
    if not isinstance(sid, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{2,90}", sid):
        raise ValueError("session_id must be a unique alphanumeric identifier")
    for key in ("objective", "summary", "environment"):
        clean_text(data.get(key))
    if not isinstance(data.get("result"), str) or data["result"] not in RESULTS:
        raise ValueError("result must be PASS/PARTIAL/FAIL/BLOCKED/NO_GO")
    if not isinstance(data.get("release_status"), str) or data["release_status"] not in ("NO_GO", "NOT_ASSESSED", "GO_APPROVED"):
        raise ValueError("release_status must be NO_GO/NOT_ASSESSED/GO_APPROVED")
    issues = data.get("issues")
    if not isinstance(issues, list) or not issues or len(issues) > 100:
        raise ValueError("issues must be a non-empty array of issue numbers")
    if any(type(number) is not int or number < 1 for number in issues):
        raise ValueError("issues must contain positive integer numbers")
    for key in ("agents", "changes", "decisions", "risks", "evidence"):
        string_list(data, key)
    string_list(data, "next_steps", required=True)
    tests = data.get("tests")
    if not isinstance(tests, list) or not tests:
        raise ValueError("tests must contain at least one result")
    for test in tests:
        if not isinstance(test, dict) or set(test) != {"name", "status", "evidence"}:
            raise ValueError("Each test requires exactly name, status, and evidence")
        if not isinstance(test["status"], str) or test["status"] not in TEST_STATES:
            raise ValueError("Test status must be PASS/FAIL/BLOCKED/NOT_RUN")
        clean_text(test["name"])
        clean_text(test["evidence"])
    return data


def render(data: dict) -> tuple[str, str]:
    sid = data["session_id"]
    branch = git("branch", "--show-current")
    sha = git("rev-parse", "HEAD")
    origin = git("rev-parse", "origin/main")
    lines = [
        f"### {sid}",
        "",
        f"- **Objetivo:** {clean_text(data['objective'])}",
        f"- **Resumo:** {clean_text(data['summary'])}",
        f"- **Resultado:** {data['result']}",
        f"- **Release:** {data['release_status']} (declaração de status, não autorização de deploy)",
        f"- **Ambiente:** {clean_text(data['environment'])}",
        f"- **Branch / HEAD pré-commit:** {branch} / {sha}",
        f"- **origin/main observado:** {origin}",
        f"- **Issues:** {', '.join('#' + str(number) for number in data['issues'])}",
    ]
    for label, key in (
        ("Agentes", "agents"), ("Mudanças", "changes"), ("Decisões", "decisions"),
        ("Riscos", "risks"), ("Evidências", "evidence"), ("Próximos passos", "next_steps"),
    ):
        values = string_list(data, key)
        lines.append(f"- **{label}:** " + ("; ".join(values) if values else "nenhum informado"))
    lines.append("- **Testes executados / não executados:**")
    for test in data["tests"]:
        lines.append(f"  - [{test['status']}] {clean_text(test['name'])} — {clean_text(test['evidence'])}")
    entry = "\n".join(lines) + "\n\n"
    snapshot = "\n".join(
        [
            f"- **Sessão:** {sid}",
            f"- **Resultado:** {data['result']} / {data['release_status']}",
            f"- **Branch/HEAD pré-commit:** {branch} / {sha}",
            f"- **Resumo:** {clean_text(data['summary'])}",
            f"- **Issues:** {', '.join('#' + str(number) for number in data['issues'])}",
            f"- **Próxima ação:** {'; '.join(string_list(data, 'next_steps'))}",
        ]
    )
    return entry, snapshot


def closeout(input_path: Path) -> int:
    errors = inspect()
    if errors:
        raise ValueError("; ".join(errors))
    data = validate(json.loads(input_path.read_text(encoding="utf-8")))
    lock_path = REPORT.with_suffix(REPORT.suffix + ".lock")
    fd: int | None = None
    lock_acquired = False
    temp_path: Path | None = None
    try:
        try:
            fd = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            lock_acquired = True
        except FileExistsError as error:
            raise ValueError(f"Memory lock exists: {lock_path}; verify the current writer") from error
        os.write(fd, f"pid={os.getpid()}\n".encode())
        os.close(fd)
        fd = None
        content = REPORT.read_text(encoding="utf-8")
        if re.search(rf"(?m)^### {re.escape(data['session_id'])}\s*$", content):
            raise ValueError("session_id is already recorded; choose a new one")
        entry, snapshot = render(data)
        before, rest = content.split(START, 1)
        _, after = rest.split(END, 1)
        content = before + START + "\n" + snapshot + "\n" + END + after
        content = content.replace(APPEND, entry + APPEND, 1)
        errors = inspect_content(content)
        if errors:
            raise ValueError("Invalid rendered report: " + "; ".join(errors))
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n", dir=REPORT.parent,
            prefix=".memory-", suffix=".tmp", delete=False,
        ) as temp:
            temp_path = Path(temp.name)
            temp.write(content)
            temp.flush()
            os.fsync(temp.fileno())
        os.replace(temp_path, REPORT)
        temp_path = None
        print(f"OK: updated canonical memory for {data['session_id']}")
        print("Review the diff; synchronize related issues only when authorized.")
        return 0
    finally:
        if fd is not None:
            os.close(fd)
        if temp_path is not None:
            temp_path.unlink(missing_ok=True)
        if lock_acquired:
            lock_path.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("start", "check", "closeout"))
    parser.add_argument("--input", type=Path, help="Sanitized JSON file for closeout")
    args = parser.parse_args()
    try:
        if args.command == "start":
            return start_session()
        if args.command == "check":
            errors = inspect()
            for error in errors:
                print("ERROR:", error)
            print("MEMORY_CHECK:", "PASS" if not errors else "FAIL")
            return 1 if errors else 0
        if args.input is None:
            parser.error("closeout requires --input")
        return closeout(args.input)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print("MEMORY_ERROR:", error, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
