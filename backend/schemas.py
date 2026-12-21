from pydantic import BaseModel, Field, field_validator

_SUPPORTED_LANGUAGES = {"python", "py", "python3", "cpp", "c++", "cc", "c"}


class MessageRequest(BaseModel):
    message: str = Field(min_length = 1 )


class SessionResponse(BaseModel):
    session_id: str


class MessageResponse(BaseModel):
    session_id: str
    answer: str


class SandboxRunRequest(BaseModel):
    language: str = Field(min_length=1, max_length=20)
    code: str = Field(min_length=1, max_length=65536)
    timeout_seconds: int = Field(default=5, ge=1, le=30)
    cpu_seconds: int = Field(default=0, ge=0, le=30)
    memory_mb: int = Field(default=128, ge=16, le=1024)

    @field_validator("language")
    @classmethod
    def validate_language(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in _SUPPORTED_LANGUAGES:
            raise ValueError("Unsupported language. Use 'python', 'cpp', or 'c'.")
        return normalized


class SandboxRunResponse(BaseModel):
    stdout: str
    stderr: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool
    memory_exceeded: bool
    backend: str
    error: str | None = None


class SandboxLimitsResponse(BaseModel):
    available: bool
    languages: list[str]
    timeout_seconds: dict[str, int]
    cpu_seconds: dict[str, int]
    memory_mb: dict[str, int]
    max_code_bytes: int


class SandboxLogEntry(BaseModel):
    timestamp: str
    language: str
    timeout_seconds: int
    cpu_seconds: int
    memory_mb: int
    backend: str
    exit_code: int
    execution_time: float
    memory_usage: int
    timed_out: bool
    memory_exceeded: bool
    error: str | None = None


class SandboxLogsResponse(BaseModel):
    logs: list[SandboxLogEntry]