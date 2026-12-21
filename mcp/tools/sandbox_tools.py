import asyncio
from datetime import datetime, timezone
import json
import logging
import os
from pathlib import Path
import sys
from typing import Annotated, TypedDict

from pydantic import Field

_REPO_ROOT = Path(__file__).resolve().parents[2]
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

try:
    from sandbox.limits import (
        DEFAULT_MEMORY_MB,
        DEFAULT_TIMEOUT_SECONDS,
        MAX_MEMORY_MB,
        MAX_TIMEOUT_SECONDS,
        MIN_MEMORY_MB,
        MIN_TIMEOUT_SECONDS,
    )
    from sandbox.runner import run_code as _sandbox_run_code

    _SANDBOX_IMPORT_ERROR: str | None = None
except ImportError as exc:
    DEFAULT_TIMEOUT_SECONDS = 5
    MIN_TIMEOUT_SECONDS = 1
    MAX_TIMEOUT_SECONDS = 30
    DEFAULT_MEMORY_MB = 128
    MIN_MEMORY_MB = 16
    MAX_MEMORY_MB = 1024
    _sandbox_run_code = None
    _SANDBOX_IMPORT_ERROR = str(exc)


class SandboxResponse(TypedDict):
    stdout: str
    stderr: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool
    memory_exceeded: bool
    backend: str
    error: str | None


logger = logging.getLogger(f"fastmcp.{__name__}")
sandbox_slots = asyncio.Semaphore(max(1, int(os.getenv("SANDBOX_MAX_CONCURRENCY", "4"))))
_DEFAULT_LOG_PATH = Path(__file__).resolve().parents[1] / "safety logs" / "sandbox.jsonl"


def _write_safety_log(
    *,
    language: str,
    timeout_seconds: int,
    cpu_seconds: int,
    memory_mb: int,
    result: SandboxResponse,
) -> None:
    log_target = os.getenv("SANDBOX_LOG_FILE", "").strip()
    log_path = Path(log_target) if log_target else _DEFAULT_LOG_PATH
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "language": language,
        "timeout_seconds": timeout_seconds,
        "cpu_seconds": cpu_seconds,
        "memory_mb": memory_mb,
        "backend": result["backend"],
        "exit_code": result["exit_code"],
        "execution_time": result["execution_time"],
        "memory_usage": result["memory_usage"],
        "timed_out": result["timed_out"],
        "memory_exceeded": result["memory_exceeded"],
        "error": result["error"],
    }
    try:
        log_path.parent.mkdir(parents=True, exist_ok=True)
        with log_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(entry) + "\n")
    except OSError as exc:
        logger.debug("sandbox_safety_log_skipped error=%s", exc)


async def run_code(
    language: Annotated[
        str,
        Field(description="Programming language to execute inside the sandbox: 'python', 'cpp', or 'c'."),
    ],
    code: Annotated[
        str,
        Field(min_length=1, max_length=65536, description="Source code to execute inside the isolated sandbox."),
    ],
    timeout_seconds: Annotated[
        int,
        Field(
            ge=MIN_TIMEOUT_SECONDS,
            le=MAX_TIMEOUT_SECONDS,
            description=f"Wall-clock timeout in seconds ({MIN_TIMEOUT_SECONDS}-{MAX_TIMEOUT_SECONDS}).",
        ),
    ] = DEFAULT_TIMEOUT_SECONDS,
    cpu_seconds: Annotated[
        int,
        Field(
            ge=0,
            le=MAX_TIMEOUT_SECONDS,
            description=(
                f"CPU time limit in seconds (1-{MAX_TIMEOUT_SECONDS}, or 0 to match timeout_seconds)."
            ),
        ),
    ] = 0,
    memory_mb: Annotated[
        int,
        Field(
            ge=MIN_MEMORY_MB,
            le=MAX_MEMORY_MB,
            description=f"Memory limit in MiB ({MIN_MEMORY_MB}-{MAX_MEMORY_MB}).",
        ),
    ] = DEFAULT_MEMORY_MB,
) -> SandboxResponse:
    """Execute Python, C, or C++ code inside an isolated sandbox with timeout, CPU, and memory limits.
    Returns stdout, stderr, exit_code, execution_time (seconds), memory_usage (KiB), and limit flags.
    """
    resolved_cpu = timeout_seconds if not cpu_seconds else cpu_seconds

    if _sandbox_run_code is None:
        response: SandboxResponse = {
            "stdout": "",
            "stderr": f"Sandbox runner is unavailable: {_SANDBOX_IMPORT_ERROR}",
            "exit_code": 1,
            "execution_time": 0.0,
            "memory_usage": 0,
            "timed_out": False,
            "memory_exceeded": False,
            "backend": "none",
            "error": "sandbox_unavailable",
        }
        _write_safety_log(
            language=language,
            timeout_seconds=timeout_seconds,
            cpu_seconds=resolved_cpu,
            memory_mb=memory_mb,
            result=response,
        )
        return response

    async with sandbox_slots:
        result = await _sandbox_run_code(
            language=language,
            code=code,
            timeout_seconds=int(timeout_seconds),
            memory_mb=int(memory_mb),
            cpu_seconds=int(resolved_cpu),
        )

    response = result.to_dict()  # type: ignore[assignment]
    logger.info(
        "run_code lang=%s backend=%s exit=%s time=%.4fs mem_kb=%s timed_out=%s mem_exceeded=%s error=%s",
        language,
        response["backend"],
        response["exit_code"],
        response["execution_time"],
        response["memory_usage"],
        response["timed_out"],
        response["memory_exceeded"],
        response["error"] or "-",
    )
    _write_safety_log(
        language=language,
        timeout_seconds=int(timeout_seconds),
        cpu_seconds=int(resolved_cpu),
        memory_mb=int(memory_mb),
        result=response,
    )
    return response
