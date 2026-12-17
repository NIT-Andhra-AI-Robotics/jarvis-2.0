"""Sandbox execution runner supporting nsjail (primary) and bwrap/rlimit fallbacks."""

from __future__ import annotations

import argparse
import asyncio
from dataclasses import asdict, dataclass
import json
import os
from pathlib import Path
import resource
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time
from typing import Literal, TypedDict

if __package__ in (None, ""):
    _REPO_ROOT = Path(__file__).resolve().parents[1]
    if str(_REPO_ROOT) not in sys.path:
        sys.path.insert(0, str(_REPO_ROOT))
    from sandbox.limits import DEFAULT_MAX_CODE_BYTES, SandboxLimits, resolve_limits
else:
    from .limits import DEFAULT_MAX_CODE_BYTES, SandboxLimits, resolve_limits

Language = Literal["python", "cpp", "c"]
BackendName = Literal["nsjail", "bwrap", "local", "none"]

_LANGUAGE_ALIASES: dict[str, Language] = {
    "python": "python",
    "py": "python",
    "python3": "python",
    "cpp": "cpp",
    "c++": "cpp",
    "cc": "cpp",
    "c": "c",
}

_LANGUAGE_FILENAMES: dict[Language, str] = {
    "python": "main.py",
    "cpp": "main.cpp",
    "c": "main.c",
}

_EXTENSION_LANGUAGES: dict[str, Language] = {
    ".py": "python",
    ".cpp": "cpp",
    ".cc": "cpp",
    ".cxx": "cpp",
    ".c": "c",
}

_NSJAIL_PATH_ENV = "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
_OOM_STDERR_MARKERS = (
    "MemoryError",
    "std::bad_alloc",
    "Cannot allocate memory",
    "Out of memory",
    "memory limit",
)

_bwrap_supported_cache: bool | None = None


class SandboxMetrics(TypedDict):
    stdout: str
    stderr: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool
    memory_exceeded: bool
    backend: str
    error: str | None


@dataclass(frozen=True)
class SandboxResult:
    """Structured sandbox execution metrics and safety-limit outcomes."""

    stdout: str
    stderr: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool = False
    memory_exceeded: bool = False
    backend: str = "local"
    error: str | None = None

    def to_dict(self) -> SandboxMetrics:
        return asdict(self)  # type: ignore[return-value]


@dataclass(frozen=True)
class _ProcessOutcome:
    stdout: str
    stderr: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool


def normalize_language(language: str) -> Language | None:
    """Normalize a language string into 'python', 'cpp', or 'c', or None if invalid."""
    if not isinstance(language, str):
        return None
    return _LANGUAGE_ALIASES.get(language.strip().lower())


def _rootfs_for_language(language: Language) -> Path:
    if language == "python":
        return Path(os.getenv("SANDBOX_PYTHON_ROOTFS", "/opt/ai-sandbox/python-rootfs"))
    return Path(os.getenv("SANDBOX_CPP_ROOTFS", "/opt/ai-sandbox/cpp-rootfs"))


def _nsjail_bin() -> str | None:
    candidate = os.getenv("SANDBOX_NSJAIL_BIN", "nsjail")
    return shutil.which(candidate)


def _use_sudo() -> bool:
    return os.getenv("SANDBOX_USE_SUDO", "false").strip().lower() in {"1", "true", "yes"}


def _use_cgroupv2() -> bool:
    return os.getenv("SANDBOX_NSJAIL_CGROUPV2", "false").strip().lower() in {"1", "true", "yes"}


def _allow_local_fallback() -> bool:
    return os.getenv("SANDBOX_ALLOW_LOCAL_FALLBACK", "true").strip().lower() not in {"0", "false", "no"}


def _probe_bwrap() -> bool:
    global _bwrap_supported_cache
    if _bwrap_supported_cache is not None:
        return _bwrap_supported_cache
    bwrap = shutil.which("bwrap")
    true_bin = shutil.which("true") or "/bin/true"
    if not bwrap:
        _bwrap_supported_cache = False
        return False
    try:
        with tempfile.TemporaryDirectory(prefix="jarvis_bwrap_probe_") as tmpdir:
            cmd = _build_bwrap_cmd(workdir=Path(tmpdir), inner_cmd=[true_bin])
            probe = subprocess.run(
                cmd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=2,
                check=False,
            )
            _bwrap_supported_cache = probe.returncode == 0
    except (OSError, subprocess.SubprocessError):
        _bwrap_supported_cache = False
    return _bwrap_supported_cache


def detect_backend(language: Language = "python") -> BackendName:
    """Select the execution backend based on SANDBOX_BACKEND and host capabilities."""
    requested = os.getenv("SANDBOX_BACKEND", "auto").strip().lower()

    if requested == "nsjail":
        if _nsjail_bin() and _rootfs_for_language(language).is_dir():
            return "nsjail"
        return "none"

    if requested == "bwrap":
        return "bwrap" if _probe_bwrap() else "none"

    if requested == "local":
        return "local"

    if requested != "auto":
        return "none"

    if _nsjail_bin() and _rootfs_for_language(language).is_dir():
        return "nsjail"
    if _probe_bwrap():
        return "bwrap"
    if _allow_local_fallback():
        return "local"
    return "none"


def _read_bounded_stream(stream, max_bytes: int, sink: dict[str, bytes | bool]) -> None:
    chunks: list[bytes] = []
    collected = 0
    truncated = False
    try:
        while True:
            chunk = stream.read(4096)
            if not chunk:
                break
            if collected < max_bytes:
                keep = chunk[: max_bytes - collected]
                chunks.append(keep)
                collected += len(keep)
                if len(keep) < len(chunk):
                    truncated = True
            else:
                truncated = True
    finally:
        try:
            stream.close()
        except OSError:
            pass
    sink["data"] = b"".join(chunks)
    sink["truncated"] = truncated


def _decode_stream(sink: dict[str, bytes | bool]) -> str:
    raw = sink.get("data", b"")
    text = raw.decode("utf-8", errors="replace") if isinstance(raw, bytes) else ""
    if sink.get("truncated"):
        text = text.rstrip("\n") + "\n...[output truncated]"
    return text


def _apply_rlimits(cpu_seconds: int, memory_mb: int) -> None:
    mem_bytes = memory_mb * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (mem_bytes, mem_bytes))
    resource.setrlimit(resource.RLIMIT_CPU, (cpu_seconds, cpu_seconds + 1))


def _kill_process_group(pid: int) -> None:
    try:
        os.killpg(pid, signal.SIGKILL)
    except ProcessLookupError:
        pass
    except OSError:
        try:
            os.kill(pid, signal.SIGKILL)
        except OSError:
            pass


def _execute_process(
    cmd: list[str],
    *,
    cwd: str,
    env: dict[str, str],
    timeout_seconds: int,
    memory_mb: int,
    max_output_bytes: int,
    apply_rlimits: bool,
    cpu_seconds: int | None = None,
    wall_grace_seconds: float = 0.0,
) -> _ProcessOutcome:
    resolved_cpu = timeout_seconds if cpu_seconds is None else cpu_seconds
    preexec = (lambda: _apply_rlimits(resolved_cpu, memory_mb)) if apply_rlimits else None
    started = time.perf_counter()

    proc = subprocess.Popen(
        cmd,
        cwd=cwd,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        start_new_session=True,
        preexec_fn=preexec,
    )

    stdout_sink: dict[str, bytes | bool] = {}
    stderr_sink: dict[str, bytes | bool] = {}
    out_thread = threading.Thread(
        target=_read_bounded_stream, args=(proc.stdout, max_output_bytes, stdout_sink), daemon=True
    )
    err_thread = threading.Thread(
        target=_read_bounded_stream, args=(proc.stderr, max_output_bytes, stderr_sink), daemon=True
    )
    out_thread.start()
    err_thread.start()

    deadline = time.monotonic() + timeout_seconds + wall_grace_seconds
    timed_out = False
    sleep_interval = 0.002
    status = 0
    rusage = None

    while True:
        reaped_pid, status, rusage = os.wait4(proc.pid, os.WNOHANG)
        if reaped_pid != 0:
            break
        if time.monotonic() >= deadline:
            timed_out = True
            _kill_process_group(proc.pid)
            _, status, rusage = os.wait4(proc.pid, 0)
            break
        time.sleep(sleep_interval)
        sleep_interval = min(0.02, sleep_interval * 1.5)

    exit_code = os.waitstatus_to_exitcode(status)
    proc.returncode = exit_code

    out_thread.join(timeout=0.5)
    err_thread.join(timeout=0.5)

    elapsed = round(time.perf_counter() - started, 4)
    memory_kb = int(rusage.ru_maxrss) if rusage is not None else 0

    return _ProcessOutcome(
        stdout=_decode_stream(stdout_sink),
        stderr=_decode_stream(stderr_sink),
        exit_code=exit_code,
        execution_time=elapsed,
        memory_usage=memory_kb,
        timed_out=timed_out,
    )


def _detect_memory_exceeded(outcome: _ProcessOutcome, memory_mb: int, extra_log: str = "") -> bool:
    if outcome.timed_out or outcome.exit_code == 0:
        return False
    combined = f"{outcome.stderr}\n{extra_log}"
    if any(marker in combined for marker in _OOM_STDERR_MARKERS):
        return True
    if outcome.exit_code in (-signal.SIGKILL, 137, -signal.SIGSEGV, 139, -signal.SIGABRT, 134):
        if outcome.memory_usage >= int(memory_mb * 1024 * 0.85):
            return True
    return False


def _detect_nsjail_timeout(outcome: _ProcessOutcome, limits: SandboxLimits, nsjail_log: str) -> bool:
    if outcome.timed_out:
        return True
    lowered = nsjail_log.lower()
    if "run time >=" in lowered or "time_limit" in lowered:
        return True
    if outcome.exit_code in (-signal.SIGXCPU, 152, 128 + signal.SIGXCPU):
        return True
    if outcome.exit_code != 0 and outcome.execution_time >= max(0.5, limits.timeout_seconds - 0.1):
        if "killing" in lowered or "timed out" in lowered:
            return True
    return False


def _build_nsjail_cmd(
    *,
    rootfs: Path,
    timeout_seconds: int,
    memory_mb: int,
    log_path: Path,
    bind_ro: list[tuple[Path, str]],
    bind_rw: list[tuple[Path, str]],
    inner_cmd: list[str],
    cpu_seconds: int | None = None,
) -> list[str]:
    nsjail = _nsjail_bin()
    if not nsjail:
        raise RuntimeError("nsjail binary not found")

    resolved_cpu = timeout_seconds if cpu_seconds is None else cpu_seconds
    cmd: list[str] = ["sudo", "-n"] if _use_sudo() else []
    cmd.extend([
        nsjail,
        "-Mo",
        "--log", str(log_path),
        "-c", str(rootfs),
        "-D", "/work",
        "-E", _NSJAIL_PATH_ENV,
        "-u", "10001",
        "-g", "10001",
        "-t", str(timeout_seconds),
        "--rlimit_as", str(memory_mb),
        "--rlimit_cpu", str(resolved_cpu),
    ])
    if _use_cgroupv2():
        cmd.extend([
            "--use_cgroupv2",
            "--cgroup_mem_max", str(memory_mb * 1024 * 1024),
        ])
    for host_path, guest_path in bind_ro:
        cmd.extend(["-R", f"{host_path}:{guest_path}"])
    for host_path, guest_path in bind_rw:
        cmd.extend(["-B", f"{host_path}:{guest_path}"])
    cmd.append("--")
    cmd.extend(inner_cmd)
    return cmd


_BWRAP_WORKDIR = "/tmp/work"


def _build_bwrap_cmd(
    *,
    workdir: Path,
    inner_cmd: list[str],
    timeout_seconds: int | None = None,
    memory_mb: int | None = None,
) -> list[str]:
    prlimit = shutil.which("prlimit")
    wrapped_inner = inner_cmd
    if prlimit and timeout_seconds is not None and memory_mb is not None:
        mem_bytes = memory_mb * 1024 * 1024
        wrapped_inner = [
            prlimit,
            f"--as={mem_bytes}",
            f"--cpu={timeout_seconds}:{timeout_seconds + 1}",
            "--",
            *inner_cmd,
        ]
    return [
        "bwrap",
        "--ro-bind", "/", "/",
        "--dev", "/dev",
        "--proc", "/proc",
        "--tmpfs", "/tmp",
        "--bind", str(workdir), _BWRAP_WORKDIR,
        "--chdir", _BWRAP_WORKDIR,
        "--unshare-net",
        "--die-with-parent",
        "--",
        *wrapped_inner,
    ]


def _run_nsjail(language: Language, code: str, limits: SandboxLimits, workdir: Path) -> SandboxResult:
    rootfs = _rootfs_for_language(language)
    src_name = _LANGUAGE_FILENAMES[language]
    src_path = workdir / src_name
    src_path.write_text(code, encoding="utf-8")
    os.chmod(src_path, 0o644)
    os.chmod(workdir, 0o755)

    clean_env = {"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"}

    if language == "python":
        log_path = workdir / "nsjail_run.log"
        cmd = _build_nsjail_cmd(
            rootfs=rootfs,
            timeout_seconds=limits.timeout_seconds,
            cpu_seconds=limits.cpu_seconds,
            memory_mb=limits.memory_mb,
            log_path=log_path,
            bind_ro=[(src_path, "/work/main.py")],
            bind_rw=[],
            inner_cmd=["/usr/local/bin/python3", "/work/main.py"],
        )
        outcome = _execute_process(
            cmd,
            cwd=str(workdir),
            env=clean_env,
            timeout_seconds=limits.timeout_seconds,
            cpu_seconds=limits.cpu_seconds,
            memory_mb=limits.memory_mb,
            max_output_bytes=limits.max_output_bytes,
            apply_rlimits=False,
            wall_grace_seconds=2.0,
        )
        nsjail_log = log_path.read_text(encoding="utf-8", errors="replace") if log_path.exists() else ""
        return _outcome_to_result(outcome, limits, backend="nsjail", nsjail_log=nsjail_log)

    compiler = "/usr/bin/g++" if language == "cpp" else "/usr/bin/gcc"
    build_dir = workdir / "build"
    build_dir.mkdir(exist_ok=True)
    os.chmod(build_dir, 0o777)

    compile_log = workdir / "nsjail_compile.log"
    compile_cmd = _build_nsjail_cmd(
        rootfs=rootfs,
        timeout_seconds=limits.compile_timeout_seconds,
        memory_mb=limits.compile_memory_mb,
        log_path=compile_log,
        bind_ro=[(src_path, f"/work/{src_name}")],
        bind_rw=[(build_dir, "/tmp")],
        inner_cmd=[compiler, "-B/usr/bin", f"/work/{src_name}", "-o", "/tmp/app"],
    )
    compile_outcome = _execute_process(
        compile_cmd,
        cwd=str(workdir),
        env=clean_env,
        timeout_seconds=limits.compile_timeout_seconds,
        memory_mb=limits.compile_memory_mb,
        max_output_bytes=limits.max_output_bytes,
        apply_rlimits=False,
        wall_grace_seconds=2.0,
    )
    compile_nsjail_log = compile_log.read_text(encoding="utf-8", errors="replace") if compile_log.exists() else ""
    binary_path = build_dir / "app"
    if compile_outcome.exit_code != 0 or not binary_path.exists():
        timed_out = _detect_nsjail_timeout(compile_outcome, limits, compile_nsjail_log)
        memory_exceeded = _detect_memory_exceeded(compile_outcome, limits.compile_memory_mb, compile_nsjail_log)
        error = "timeout" if timed_out else ("memory_limit_exceeded" if memory_exceeded else "compile_error")
        return SandboxResult(
            stdout=compile_outcome.stdout,
            stderr=compile_outcome.stderr,
            exit_code=compile_outcome.exit_code or 1,
            execution_time=compile_outcome.execution_time,
            memory_usage=compile_outcome.memory_usage,
            timed_out=timed_out,
            memory_exceeded=memory_exceeded,
            backend="nsjail",
            error=error,
        )

    os.chmod(binary_path, 0o755)
    run_log = workdir / "nsjail_run.log"
    run_cmd = _build_nsjail_cmd(
        rootfs=rootfs,
        timeout_seconds=limits.timeout_seconds,
        cpu_seconds=limits.cpu_seconds,
        memory_mb=limits.memory_mb,
        log_path=run_log,
        bind_ro=[(binary_path, "/work/app")],
        bind_rw=[],
        inner_cmd=["/work/app"],
    )
    run_outcome = _execute_process(
        run_cmd,
        cwd=str(workdir),
        env=clean_env,
        timeout_seconds=limits.timeout_seconds,
        cpu_seconds=limits.cpu_seconds,
        memory_mb=limits.memory_mb,
        max_output_bytes=limits.max_output_bytes,
        apply_rlimits=False,
        wall_grace_seconds=2.0,
    )
    run_nsjail_log = run_log.read_text(encoding="utf-8", errors="replace") if run_log.exists() else ""
    return _outcome_to_result(run_outcome, limits, backend="nsjail", nsjail_log=run_nsjail_log)


def _run_host_or_bwrap(
    language: Language,
    code: str,
    limits: SandboxLimits,
    workdir: Path,
    backend: Literal["bwrap", "local"],
) -> SandboxResult:
    src_name = _LANGUAGE_FILENAMES[language]
    src_path = workdir / src_name
    src_path.write_text(code, encoding="utf-8")
    guest_workdir = str(workdir) if backend == "local" else _BWRAP_WORKDIR
    clean_env = {
        "PATH": os.getenv("PATH", "/usr/local/bin:/usr/bin:/bin"),
        "HOME": guest_workdir,
        "TMPDIR": guest_workdir,
    }
    bwrap_uses_prlimit = backend == "bwrap" and bool(shutil.which("prlimit"))

    if language == "python":
        inner_cmd = [sys.executable, f"{guest_workdir}/{src_name}"]
        cmd = (
            _build_bwrap_cmd(
                workdir=workdir,
                inner_cmd=inner_cmd,
                timeout_seconds=limits.cpu_seconds,
                memory_mb=limits.memory_mb,
            )
            if backend == "bwrap"
            else inner_cmd
        )
        outcome = _execute_process(
            cmd,
            cwd=str(workdir),
            env=clean_env,
            timeout_seconds=limits.timeout_seconds,
            cpu_seconds=limits.cpu_seconds,
            memory_mb=limits.memory_mb,
            max_output_bytes=limits.max_output_bytes,
            apply_rlimits=not bwrap_uses_prlimit,
        )
        return _outcome_to_result(outcome, limits, backend=backend)

    compiler_name = "g++" if language == "cpp" else "gcc"
    compiler = shutil.which(compiler_name)
    if not compiler:
        return SandboxResult(
            stdout="",
            stderr=f"Compiler '{compiler_name}' is not installed on this host.",
            exit_code=1,
            execution_time=0.0,
            memory_usage=0,
            backend=backend,
            error="sandbox_unavailable",
        )

    binary_path = workdir / "app"
    inner_compile = [
        compiler,
        f"{guest_workdir}/{src_name}",
        "-o",
        f"{guest_workdir}/app",
    ]
    compile_cmd = (
        _build_bwrap_cmd(
            workdir=workdir,
            inner_cmd=inner_compile,
            timeout_seconds=limits.compile_timeout_seconds,
            memory_mb=limits.compile_memory_mb,
        )
        if backend == "bwrap"
        else inner_compile
    )
    compile_outcome = _execute_process(
        compile_cmd,
        cwd=str(workdir),
        env=clean_env,
        timeout_seconds=limits.compile_timeout_seconds,
        memory_mb=limits.compile_memory_mb,
        max_output_bytes=limits.max_output_bytes,
        apply_rlimits=not bwrap_uses_prlimit,
    )
    if compile_outcome.exit_code != 0 or not binary_path.exists():
        memory_exceeded = _detect_memory_exceeded(compile_outcome, limits.compile_memory_mb)
        error = (
            "timeout" if compile_outcome.timed_out
            else ("memory_limit_exceeded" if memory_exceeded else "compile_error")
        )
        return SandboxResult(
            stdout=compile_outcome.stdout,
            stderr=compile_outcome.stderr,
            exit_code=compile_outcome.exit_code or 1,
            execution_time=compile_outcome.execution_time,
            memory_usage=compile_outcome.memory_usage,
            timed_out=compile_outcome.timed_out,
            memory_exceeded=memory_exceeded,
            backend=backend,
            error=error,
        )

    inner_run = [f"{guest_workdir}/app"]
    run_cmd = (
        _build_bwrap_cmd(
            workdir=workdir,
            inner_cmd=inner_run,
            timeout_seconds=limits.cpu_seconds,
            memory_mb=limits.memory_mb,
        )
        if backend == "bwrap"
        else inner_run
    )
    run_outcome = _execute_process(
        run_cmd,
        cwd=str(workdir),
        env=clean_env,
        timeout_seconds=limits.timeout_seconds,
        cpu_seconds=limits.cpu_seconds,
        memory_mb=limits.memory_mb,
        max_output_bytes=limits.max_output_bytes,
        apply_rlimits=not bwrap_uses_prlimit,
    )
    return _outcome_to_result(run_outcome, limits, backend=backend)


def _outcome_to_result(
    outcome: _ProcessOutcome,
    limits: SandboxLimits,
    *,
    backend: str,
    nsjail_log: str = "",
) -> SandboxResult:
    timed_out = (
        _detect_nsjail_timeout(outcome, limits, nsjail_log)
        if backend == "nsjail"
        else (outcome.timed_out or outcome.exit_code in (-signal.SIGXCPU, 152))
    )
    memory_exceeded = _detect_memory_exceeded(outcome, limits.memory_mb, nsjail_log)

    stderr = outcome.stderr
    if timed_out:
        error: str | None = "timeout"
        if not stderr:
            stderr = f"Execution timed out after {limits.timeout_seconds}s"
    elif memory_exceeded:
        error = "memory_limit_exceeded"
        if not stderr:
            stderr = f"Execution exceeded {limits.memory_mb} MiB memory limit"
    elif outcome.exit_code != 0:
        error = "runtime_error"
    else:
        error = None

    return SandboxResult(
        stdout=outcome.stdout,
        stderr=stderr,
        exit_code=outcome.exit_code,
        execution_time=outcome.execution_time,
        memory_usage=outcome.memory_usage,
        timed_out=timed_out,
        memory_exceeded=memory_exceeded,
        backend=backend,
        error=error,
    )


def _run_code_sync(
    language: str,
    code: str,
    timeout_seconds: int | None,
    memory_mb: int | None,
    cpu_seconds: int | None = None,
) -> SandboxResult:
    lang = normalize_language(language)
    if lang is None:
        return SandboxResult(
            stdout="",
            stderr="Unsupported language. Supported values: python, cpp, c.",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    if not isinstance(code, str) or not code.strip():
        return SandboxResult(
            stdout="",
            stderr="Code must be a non-empty string.",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    try:
        limits = resolve_limits(
            timeout_seconds=timeout_seconds,
            memory_mb=memory_mb,
            cpu_seconds=cpu_seconds,
        )
    except ValueError as exc:
        return SandboxResult(
            stdout="",
            stderr=str(exc),
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    if len(code.encode("utf-8", errors="replace")) > limits.max_code_bytes:
        return SandboxResult(
            stdout="",
            stderr=f"Code size exceeds maximum allowed {limits.max_code_bytes} bytes.",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    backend = detect_backend(lang)
    if backend == "none":
        return SandboxResult(
            stdout="",
            stderr="No sandbox runtime is available on this host.",
            exit_code=1,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="sandbox_unavailable",
        )

    with tempfile.TemporaryDirectory(prefix="jarvis_sandbox_") as tmpdir:
        workdir = Path(tmpdir)
        if backend == "nsjail":
            return _run_nsjail(lang, code, limits, workdir)
        return _run_host_or_bwrap(lang, code, limits, workdir, backend)


async def run_code(
    language: str,
    code: str,
    timeout_seconds: int | None = None,
    memory_mb: int | None = None,
    cpu_seconds: int | None = None,
) -> SandboxResult:
    """Execute Python or C/C++ code in an isolated sandbox with timeout, CPU, and memory limits."""
    return await asyncio.to_thread(_run_code_sync, language, code, timeout_seconds, memory_mb, cpu_seconds)


def language_from_path(file_path: str | Path) -> Language | None:
    """Infer 'python', 'cpp', or 'c' from a source file extension."""
    return _EXTENSION_LANGUAGES.get(Path(file_path).suffix.lower())


async def run_file(
    file_path: str | Path,
    language: str | None = None,
    timeout_seconds: int | None = None,
    memory_mb: int | None = None,
    cpu_seconds: int | None = None,
) -> SandboxResult:
    """Read a Python or C/C++ source file and execute it inside the sandbox."""
    path = Path(file_path)
    if not path.is_file():
        return SandboxResult(
            stdout="",
            stderr=f"Source file not found: {path}",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    inferred = language if language is not None else language_from_path(path)
    if inferred is None:
        return SandboxResult(
            stdout="",
            stderr=f"Cannot infer language from extension '{path.suffix}'. Pass --language explicitly.",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    if path.stat().st_size > DEFAULT_MAX_CODE_BYTES:
        return SandboxResult(
            stdout="",
            stderr=f"Code size exceeds maximum allowed {DEFAULT_MAX_CODE_BYTES} bytes.",
            exit_code=2,
            execution_time=0.0,
            memory_usage=0,
            backend="none",
            error="invalid_input",
        )

    code = path.read_text(encoding="utf-8", errors="replace")
    return await run_code(
        language=inferred,
        code=code,
        timeout_seconds=timeout_seconds,
        memory_mb=memory_mb,
        cpu_seconds=cpu_seconds,
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Execute a Python, C, or C++ file in the sandbox.")
    parser.add_argument("file", nargs="?", help="Path to the source file (.py, .cpp, .c)")
    parser.add_argument("--file", dest="file_flag", help="Path to the source file")
    parser.add_argument("--code", help="Inline source code string (alternative to passing a file)")
    parser.add_argument("--language", help="Language: python, cpp, or c (inferred from file extension if omitted)")
    parser.add_argument("--timeout", type=int, default=None, help="Wall-clock timeout in seconds (1-30)")
    parser.add_argument("--cpu", type=int, default=None, help="CPU time limit in seconds (1-30; defaults to --timeout)")
    parser.add_argument("--memory", type=int, default=None, help="Memory limit in MiB (16-1024)")
    args = parser.parse_args(argv)

    source_file = args.file_flag or args.file
    if args.code is not None and source_file is not None:
        parser.error("Provide either a file path or --code, not both.")
    if args.code is None and source_file is None:
        parser.error("Provide a source file path or --code.")

    if args.code is not None:
        if not args.language:
            parser.error("--language is required when using --code.")
        result = asyncio.run(
            run_code(
                language=args.language,
                code=args.code,
                timeout_seconds=args.timeout,
                memory_mb=args.memory,
                cpu_seconds=args.cpu,
            )
        )
    else:
        result = asyncio.run(
            run_file(
                file_path=source_file,
                language=args.language,
                timeout_seconds=args.timeout,
                memory_mb=args.memory,
                cpu_seconds=args.cpu,
            )
        )

    print(json.dumps(result.to_dict(), indent=2))
    return 0 if result.error is None else 1


if __name__ == "__main__":
    raise SystemExit(main())

