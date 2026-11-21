#!/usr/bin/env python3
"""PubSystem shared operational memory: read-only preflight and single-writer closeout.

Use: python scripts/agent_memory.py start
     python scripts/agent_memory.py check
     python scripts/agent_memory.py closeout --input path/to/sanitized-session.json

No network, credentials, production access or git mutations are performed.
"""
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
MANDATORY = [
    "AGENTS.md",
    "docs/current/RELATORIO_OPERACIONAL_CONTINUO.md",
    "docs/current/STATUS_PROJETO.md",
    ".agents/README.md",
    ".agents/core/Agents.md",
    ".agents/core/AGENTE_IDE_ROADMAP.md",
    ".agents/core/PROTOCOLO_FERRAMENTAS.md",
]
START = "<!-- AUTO-SNAPSHOT-START -->"
END = "<!-- AUTO-SNAPSHOT-END -->"
APPEND = "<!-- APPEND-SESSIONS-BELOW -->"
RESULTS = {"PASS", "PARTIAL", "FAIL", "BLOCKED", "NO_GO"}
TEST_STATES = {"PASS", "FAIL", "BLOCKED", "NOT_RUN"}
SENSITIVE = re.compile(
    r"(?i)(sk-proj-[a-z0-9_-]{12,}|ghp_[a-z0-9]{20,}|"
    r"authorization\s*:\s*bearer\s+[a-z0-9._-]{16,}|"\n    r"bearer\s+[a-z0-9._-]{24,}|"
    r"-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)"
)


def git(*args: str) -> str:
    p = subprocess.run(
        ["git", *args], cwd=ROOT, check=False, capture_output=True, text=True
    )
    return p.stdout.strip() if p.returncode == 0 else "UNAVAILABLE"


def inspect() -> list[str]:
    errors = [f"Missing required: {path}" for path in MANDATORY if not (ROOT / path).is_file()]
    if not REPORT.is_file():
        return errors
    content = REPORT.read_text(encoding="utf-8")
    for marker in (START, END, APPEND, "## ESTADO CONSOLIDADO", "## HISTÓRICO DE SESSÕES"):
        if content.count(marker) != 1:
            errors.append(f"Expected one occurrence of {marker!r}, found {content.count(marker)}")
    if content.index(START) >= content.index(END) if START in content and END in content else False:
        errors.append("Snapshot markers are not ordered")
    if SENSITIVE.search(content):
        errors.append("Potential secret in report. Remove it before committing.")
    return errors


def start_session() -> int:
    errors = inspect()
    print("READ_MEMORY_FIRST: " + ("FAIL" if errors else "PASS"))
    for error in errors:
        print("ERROR:", error)
    print("Read each mandatory document before planning or editing:")
    for path in MANDATORY:
        print(" -", path)
    print("Baseline:")
    print(" branch:", git("branch", "--show-current"))
    print(" HEAD:", git("rev-parse", "HEAD"))
    print(" origin/main:", git("rev-parse", "origin/main"))
    print(" git status --short:\n", git("status", "--short") or "(clean)")
    if REPORT.is_file():
        report = REPORT.read_text(encoding="utf-8")
        current = report.split("## HISTÓRICO DE SESSÕES", 1)[0]
        print("\nCurrent operational memory (summary):\n", current)
    return 1 if errors else 0


def clean(value: object, limit: int = 1200) -> str:
    if not isinstance(value, str):
        raise ValueError("All narrative fields must be strings")
    result = " ".join(value.strip().split())
    if not result or len(result) > limit:
        raise ValueError(f"Text must contain 1..{limit} characters")
    if SENSITIVE.search(result):
        raise ValueError("Potential secret in input. Redact before closeout.")
    return result.replace("|", r"\|").replace("\x00", "")


def items(data: dict, key: str, required: bool = False) -> list[str]:
    raw = data.get(key, [])
    if not isinstance(raw, list) or (required and not raw):
        raise ValueError(f"{key} must be a {'non-empty ' if required else ''}array")
    if len(raw) > 100:
        raise ValueError(f"{key} has too many entries")
    return [clean(value) for value in raw]


def validate(data: object) -> dict:
    if not isinstance(data, dict):
        raise ValueError("Input must be a JSON object")
    sid = data.get("session_id")
    if not isinstance(sid, str) or not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._-]{2,90}", sid):
        raise ValueError("session_id must be an alphanumeric, unique identifier")
    for key in ("objective", "summary", "environment"):
        clean(data.get(key))
    if data.get("result") not in RESULTS:
        raise ValueError("result must be PASS/PARTIAL/FAIL/BLOCKED/NO_GO")
    if data.get("release_status") not in ("NO_GO", "NOT_ASSESSED", "GO_APPROVED"):
        raise ValueError("release_status must be NO_GO/NOT_ASSESSED/GO_APPROVED")
    numbers = data.get("issues")
    if not isinstance(numbers, list) or not numbers or len(numbers) > 100:
        raise ValueError("issues must be a non-empty array of issue numbers")
    if any(type(n) is not int or n < 1 for n in numbers):
        raise ValueError("issues must contain positive integer issue numbers")
    for key in ("agents", "changes", "decisions", "risks", "next_steps", "evidence"):
        items(data, key, required=(key == "next_steps"))
    tests = data.get("tests")
    if not isinstance(tests, list) or not tests:
        raise ValueError("tests must include PASS/FAIL/BLOCKED/NOT_RUN entries")
    for test in tests:
        if not isinstance(test, dict) or test.get("status") not in TEST_STATES:
            raise ValueError("Invalid test status")
        clean(test.get("name"))
        clean(test.get("evidence"))
    return data


def render_closeout(d: dict) -> tuple[str, str]:
    sid = d["session_id"]
    sha = git("rev-parse", "HEAD")
    branch = git("branch", "--show-current")
    origin = git("rev-parse", "origin/main")
    lines = [
        f"### {sid}", "",
        f"- **Objetivo:** {clean(d['objective'])}",
        f"- **Resumo:** {clean(d['summary'])}",
        f"- **Resultado:** {d['result']}",
        f"- **Release:** {d['release_status']} (status declarado, não autorização de deploy)",
        f"- **Ambiente:** {clean(d['environment'])}",
        f"- **Branch / HEAD antes do commit de memória:** {branch} / {sha}",
        f"- **origin/main observado:** {origin}",
        f"- **Issues:** {', '.join('#' + str(n) for n in d['issues'])}",
    ]
    for label, key in (
        ("Agentes", "agents"), ("Mudanças", "changes"), ("Decisões", "decisions"),
        ("Riscos", "risks"), ("Evidências", "evidence"), ("Próximos passos", "next_steps"),
    ):
        values = items(d, key)
        lines.append(f"- **{label}:** " + ("; ".join(values) if values else "nenhum informado"))
    lines += ["- **Testes executados / não executados:**"]
    for test in d["tests"]:
        lines.append(
            f"  - [{test['status']}] {clean(test['name'])} — {clean(test['evidence'])}"
        )
    lines += ["", ""]
    snapshot = "\n".join([
        f"- **Sessão:** {sid}",
        f"- **Resultado:** {d['result']} / {d['release_status']}",
        f"- **Branch/HEAD pré-commit:** {branch} / {sha}",
        f"- **Resumo:** {clean(d['summary'])}",
        f"- **Issues:** {', '.join('#' + str(n) for n in d['issues'])}",
        f"- **Próxima ação:** {'; '.join(items(d, 'next_steps'))}",
    ])
    return "\n".join(lines), snapshot


def closeout(input_path: Path) -> int:
    errors = inspect()
    if errors:
        raise ValueError("; ".join(errors))
    data = validate(json.loads(input_path.read_text(encoding="utf-8")))
    lock = REPORT.with_suffix(".md.lock")
    fd = None
    try:
        try:
            fd = os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            os.write(fd, f"pid={os.getpid()}\n".encode())
        except FileExistsError as exc:
            raise ValueError(f"Memory lock exists: {lock}. Check the other writer.") from exc
        finally:
            if fd is not None:
                os.close(fd)
        content = REPORT.read_text(encoding="utf-8")
        if re.search(rf"(?m)^### {re.escape(data['session_id'])}\s*$", content):
            raise ValueError("session_id is already recorded; choose a new one")
        entry, snapshot = render_closeout(data)
        head, rest = content.split(START, 1)
        old, tail = rest.split(END, 1)
        del old
        content = head + START + "\n" + snapshot + "\n" + END + tail
        content = content.replace(APPEND, entry + APPEND, 1)
        with tempfile.NamedTemporaryFile(
            mode="w", encoding="utf-8", newline="\n",
            dir=REPORT.parent, prefix=".memory-", suffix=".tmp", delete=False
        ) as tmp:
            tmp.write(content)
            temp_path = Path(tmp.name)
        try:
            os.replace(temp_path, REPORT)
        finally:
            temp_path.unlink(missing_ok=True)
        print(f"OK: updated canonical memory for session {data['session_id']}")
        print("Review git diff, synchronize issue(s), and commit only when authorized.")
        return 0
    finally:
        if fd is not None:
            lock.unlink(missing_ok=True)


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
    except (OSError, ValueError, json.JSONDecodeError) as exc:
        print("MEMORY_ERROR:", exc, file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
