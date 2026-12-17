"""Safety limit definitions and validation for sandbox code execution."""

from dataclasses import dataclass
import os


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return int(raw)
    except ValueError:
        return default


MIN_TIMEOUT_SECONDS = 1
MAX_TIMEOUT_SECONDS = max(MIN_TIMEOUT_SECONDS, _env_int("SANDBOX_MAX_TIMEOUT_SECONDS", 30))
DEFAULT_TIMEOUT_SECONDS = max(
    MIN_TIMEOUT_SECONDS,
    min(MAX_TIMEOUT_SECONDS, _env_int("SANDBOX_DEFAULT_TIMEOUT_SECONDS", 5)),
)

MIN_MEMORY_MB = 16
MAX_MEMORY_MB = max(MIN_MEMORY_MB, _env_int("SANDBOX_MAX_MEMORY_MB", 1024))
DEFAULT_MEMORY_MB = max(
    MIN_MEMORY_MB,
    min(MAX_MEMORY_MB, _env_int("SANDBOX_DEFAULT_MEMORY_MB", 128)),
)

DEFAULT_COMPILE_TIMEOUT_SECONDS = max(
    MIN_TIMEOUT_SECONDS,
    min(MAX_TIMEOUT_SECONDS, _env_int("SANDBOX_COMPILE_TIMEOUT_SECONDS", 10)),
)
DEFAULT_COMPILE_MEMORY_MB = max(
    64,
    min(MAX_MEMORY_MB, _env_int("SANDBOX_COMPILE_MEMORY_MB", 512)),
)

DEFAULT_MAX_OUTPUT_BYTES = max(1024, _env_int("SANDBOX_MAX_OUTPUT_BYTES", 64 * 1024))
DEFAULT_MAX_CODE_BYTES = max(1024, _env_int("SANDBOX_MAX_CODE_BYTES", 64 * 1024))


@dataclass(frozen=True)
class SandboxLimits:
    """Validated resource safety limits enforced on a sandbox execution."""

    timeout_seconds: int = DEFAULT_TIMEOUT_SECONDS
    memory_mb: int = DEFAULT_MEMORY_MB
    cpu_seconds: int = DEFAULT_TIMEOUT_SECONDS
    compile_timeout_seconds: int = DEFAULT_COMPILE_TIMEOUT_SECONDS
    compile_memory_mb: int = DEFAULT_COMPILE_MEMORY_MB
    max_output_bytes: int = DEFAULT_MAX_OUTPUT_BYTES
    max_code_bytes: int = DEFAULT_MAX_CODE_BYTES


def _validate_int_range(value: int | None, default: int, minimum: int, maximum: int, label: str) -> int:
    if value is None:
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{label} must be an integer")
    if not minimum <= value <= maximum:
        raise ValueError(f"{label} must be between {minimum} and {maximum}")
    return value


def resolve_limits(
    timeout_seconds: int | None = None,
    memory_mb: int | None = None,
    cpu_seconds: int | None = None,
) -> SandboxLimits:
    """Validate requested timeout, CPU, and memory limits against hard safety bounds."""
    resolved_timeout = _validate_int_range(
        timeout_seconds,
        DEFAULT_TIMEOUT_SECONDS,
        MIN_TIMEOUT_SECONDS,
        MAX_TIMEOUT_SECONDS,
        "timeout_seconds",
    )
    resolved_cpu = _validate_int_range(
        cpu_seconds,
        resolved_timeout,
        MIN_TIMEOUT_SECONDS,
        MAX_TIMEOUT_SECONDS,
        "cpu_seconds",
    )
    resolved_memory = _validate_int_range(
        memory_mb,
        DEFAULT_MEMORY_MB,
        MIN_MEMORY_MB,
        MAX_MEMORY_MB,
        "memory_mb",
    )
    return SandboxLimits(
        timeout_seconds=resolved_timeout,
        memory_mb=resolved_memory,
        cpu_seconds=resolved_cpu,
    )

