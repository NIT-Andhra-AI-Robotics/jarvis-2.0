from __future__ import annotations

from collections import deque
from collections.abc import Callable, Iterable, Mapping, Sequence
from contextlib import ExitStack, asynccontextmanager, contextmanager, redirect_stdout
from copy import deepcopy
from dataclasses import dataclass, field
import inspect
import io
import json
from pathlib import Path
import socket
import sys
import tempfile
from typing import TYPE_CHECKING, Any
from unittest.mock import patch

if TYPE_CHECKING:
    from aiohttp import web
    from openai.types.chat import ChatCompletion


REPO_ROOT = Path(__file__).resolve().parent.parent
MCP_DIR = REPO_ROOT / "mcp"


def ensure_mcp_path() -> None:
    """Ensure the repository root and mcp directory are importable on sys.path."""
    for path in (REPO_ROOT, MCP_DIR):
        path_str = str(path)
        if path_str not in sys.path:
            sys.path.append(path_str)


@contextmanager
def temp_db_path():
    """Patch DB_PATH in config and connection modules to a temporary SQLite file."""
    import backend.config
    import backend.database.connection

    with tempfile.TemporaryDirectory(prefix="jarvis-test-db-") as tmp_dir:
        db_path = Path(tmp_dir) / "test_jarvis.db"
        with (
            patch("backend.config.DB_PATH", db_path),
            patch("backend.database.connection.DB_PATH", db_path),
        ):
            yield db_path


@asynccontextmanager
async def temp_db(*, initialize: bool = True, quiet: bool = True):
    """Yield a temporary SQLite DB path, optionally initializing the schema."""
    from backend.database.connection import init_db

    with temp_db_path() as db_path:
        if initialize:
            if quiet:
                with redirect_stdout(io.StringIO()):
                    await init_db()
            else:
                await init_db()
        yield db_path


@dataclass(frozen=True)
class RecordedRequest:
    """Captured HTTP request metadata and body from LoopbackServer."""

    method: str
    path: str
    path_qs: str
    query: dict[str, str]
    headers: dict[str, str]
    body: bytes


class LoopbackServer:
    """Real aiohttp.web HTTP server bound to 127.0.0.1 on an ephemeral port."""

    def __init__(
        self,
        routes: Mapping[str | tuple[str, str], Callable[..., Any]]
        | Sequence[Any]
        | None = None,
    ) -> None:
        from aiohttp import web

        self._web = web
        self.requests: list[RecordedRequest] = []
        self.app: web.Application = web.Application(middlewares=[self._record_middleware])
        self._runner: web.AppRunner | None = None
        self._site: web.TCPSite | None = None
        self.port: int | None = None

        if isinstance(routes, Mapping):
            for key, handler in routes.items():
                if isinstance(key, tuple):
                    method, path = key
                else:
                    method, path = "GET", key
                self.add_route(method, path, handler)
        elif routes is not None:
            self.app.add_routes(routes)

    @property
    def base_url(self) -> str:
        """Return the base HTTP URL for the running loopback server."""
        if self.port is None:
            raise RuntimeError("LoopbackServer has not been started")
        return f"http://127.0.0.1:{self.port}"

    def url(self, path: str = "/") -> str:
        """Build a full loopback URL for a relative path."""
        suffix = path if path.startswith("/") else f"/{path}"
        return f"{self.base_url}{suffix}"

    def add_route(self, method: str, path: str, handler: Callable[..., Any]) -> None:
        """Register an aiohttp.web route handler before the server starts."""
        self.app.router.add_route(method.upper(), path, handler)

    def add_get(self, path: str, handler: Callable[..., Any]) -> None:
        """Register a GET route handler."""
        self.add_route("GET", path, handler)

    def add_post(self, path: str, handler: Callable[..., Any]) -> None:
        """Register a POST route handler."""
        self.add_route("POST", path, handler)

    async def start(self) -> "LoopbackServer":
        """Bind and start the loopback HTTP server on 127.0.0.1."""
        if self._runner is not None:
            return self
        runner = self._web.AppRunner(self.app)
        await runner.setup()
        try:
            site = self._web.TCPSite(runner, "127.0.0.1", 0)
            await site.start()
            self._runner = runner
            self._site = site
            self.port = int(runner.addresses[0][1])
            return self
        except BaseException:
            await runner.cleanup()
            raise

    async def close(self) -> None:
        """Stop the loopback server and release its listening socket."""
        if self._runner is not None:
            try:
                await self._runner.cleanup()
            finally:
                self._runner = None
                self._site = None
                self.port = None

    async def __aenter__(self) -> "LoopbackServer":
        await self.start()
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.close()

    def _make_record(self, request: "web.Request", body: bytes) -> RecordedRequest:
        return RecordedRequest(
            method=request.method,
            path=request.path,
            path_qs=request.path_qs,
            query=dict(request.query),
            headers=dict(request.headers),
            body=body,
        )

    @property
    def _record_middleware(self):
        web = self._web

        @web.middleware
        async def middleware(request: "web.Request", handler):
            body = await request.read()
            self.requests.append(self._make_record(request, body))
            return await handler(request)

        return middleware


@contextmanager
def allow_loopback_http(
    *,
    allowed_ports: Iterable[int] = (),
    host_ports: Mapping[str, int] | None = None,
):
    """Relax SSRF/DNS checks strictly for specified 127.0.0.1 ports or mapped test hosts."""
    ensure_mcp_path()
    from yarl import URL
    import tools.web_fetch as web_fetch
    import tools.web_search as web_search

    allowed_port_set = {int(port) for port in allowed_ports}
    mapped_hosts = {host.lower().rstrip("."): int(port) for host, port in (host_ports or {}).items()}
    orig_require_public = web_fetch.require_public
    orig_public_url = web_fetch.public_url
    orig_resolve = web_fetch.PublicResolver.resolve

    def patched_require_public(host: str) -> None:
        if host == "127.0.0.1":
            return None
        return orig_require_public(host)

    def patched_public_url(value: str | URL) -> URL:
        try:
            parsed = URL(value).with_fragment(None)
        except (ValueError, UnicodeError):
            return orig_public_url(value)
        if (
            parsed.scheme == "http"
            and parsed.raw_host == "127.0.0.1"
            and parsed.raw_user is None
            and parsed.raw_password is None
            and parsed.port in allowed_port_set
        ):
            return parsed
        return orig_public_url(value)

    async def patched_resolve(self, host: str, port: int = 0, family: int = socket.AF_UNSPEC):
        normalized = host.lower().rstrip(".")
        resolved_port = mapped_hosts.get(normalized)
        if resolved_port is None and host == "127.0.0.1" and port in allowed_port_set:
            resolved_port = port
        if resolved_port is not None:
            return [
                {
                    "hostname": host,
                    "host": "127.0.0.1",
                    "port": resolved_port,
                    "family": socket.AF_INET,
                    "proto": socket.IPPROTO_TCP,
                    "flags": socket.AI_NUMERICHOST,
                }
            ]
        return await orig_resolve(self, host, port=port, family=family)

    with ExitStack() as stack:
        active = [stack.enter_context(patch.object(web_fetch, "require_public", patched_require_public))]
        active.append(stack.enter_context(patch.object(web_fetch.PublicResolver, "resolve", patched_resolve)))
        if allowed_port_set:
            active.append(stack.enter_context(patch.object(web_fetch, "public_url", patched_public_url)))
            active.append(stack.enter_context(patch.object(web_search, "public_url", patched_public_url)))
        yield active


def make_tool_call(
    name: str,
    arguments: Mapping[str, Any] | str,
    call_id: str = "call_1",
) -> dict[str, Any]:
    """Build an OpenAI chat completion tool_call dictionary."""
    serialized = arguments if isinstance(arguments, str) else json.dumps(dict(arguments))
    return {
        "id": call_id,
        "type": "function",
        "function": {
            "name": name,
            "arguments": serialized,
        },
    }


def make_chat_completion(
    content: str | None = None,
    tool_calls: Sequence[dict[str, Any]] | None = None,
    *,
    model: str = "test-model",
    completion_id: str = "chatcmpl-test",
) -> "ChatCompletion":
    """Build an authentic OpenAI ChatCompletion Pydantic model."""
    from openai.types.chat import ChatCompletion

    message: dict[str, Any] = {
        "role": "assistant",
        "content": content,
    }
    if tool_calls:
        message["tool_calls"] = list(tool_calls)

    payload = {
        "id": completion_id,
        "object": "chat.completion",
        "created": 0,
        "model": model,
        "choices": [
            {
                "index": 0,
                "finish_reason": "tool_calls" if tool_calls else "stop",
                "message": message,
            }
        ],
    }
    return ChatCompletion.model_validate(payload)


def make_text_completion(
    content: str,
    *,
    model: str = "test-model",
    completion_id: str = "chatcmpl-test",
) -> "ChatCompletion":
    """Build a final assistant text ChatCompletion without tool calls."""
    return make_chat_completion(content=content, model=model, completion_id=completion_id)


def make_tool_completion(
    tool_calls: Sequence[dict[str, Any]],
    content: str | None = None,
    *,
    model: str = "test-model",
    completion_id: str = "chatcmpl-test",
) -> "ChatCompletion":
    """Build an assistant ChatCompletion requesting one or more tool calls."""
    return make_chat_completion(
        content=content,
        tool_calls=tool_calls,
        model=model,
        completion_id=completion_id,
    )


@dataclass(frozen=True)
class RecordedLLMRequest:
    """Deep-copied arguments sent to AsyncOpenAI.chat.completions.create."""

    model: str
    messages: list[dict[str, Any]]
    tools: Any
    extra: dict[str, Any] = field(default_factory=dict)


class _FakeCompletions:
    def __init__(self, owner: "FakeAsyncOpenAI") -> None:
        self._owner = owner

    async def create(
        self,
        *,
        model: str,
        messages: Sequence[Mapping[str, Any]],
        tools: Any = None,
        **kwargs: Any,
    ) -> Any:
        return await self._owner._handle_create(
            model=model,
            messages=messages,
            tools=tools,
            extra=kwargs,
        )


class _FakeChatNamespace:
    def __init__(self, owner: "FakeAsyncOpenAI") -> None:
        self.completions = _FakeCompletions(owner)


def _pop_queue_item(queue: deque[Any]) -> Any:
    if not queue:
        raise AssertionError("No fake LLM responses left in queue")
    item = queue.popleft()
    if isinstance(item, BaseException):
        raise item
    if isinstance(item, type) and issubclass(item, BaseException):
        raise item()
    return item


class FakeAsyncOpenAI:
    """In-memory fake matching the AsyncOpenAI surface used by LLMClient."""

    def __init__(
        self,
        responses: Iterable[Any] | Callable[..., Any] = (),
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        _shared_queue: deque[Any] | None = None,
        _on_request: Callable[[RecordedLLMRequest], None] | None = None,
        **init_kwargs: Any,
    ) -> None:
        self.base_url = base_url
        self.api_key = api_key
        self.init_kwargs = dict(init_kwargs)
        self._responder = responses if callable(responses) else None
        if _shared_queue is not None:
            self._queue = _shared_queue
        elif self._responder is not None:
            self._queue = deque()
        else:
            self._queue = deque(responses)
        self._on_request = _on_request
        self.requests: list[RecordedLLMRequest] = []
        self.closed = False
        self.close_count = 0
        self.chat = _FakeChatNamespace(self)

    def enqueue(self, *items: Any) -> None:
        """Append additional scripted completions or exceptions to the queue."""
        if self._responder is not None:
            raise TypeError("Cannot enqueue responses when using a callable responder")
        self._queue.extend(items)

    async def _handle_create(
        self,
        *,
        model: str,
        messages: Sequence[Mapping[str, Any]],
        tools: Any,
        extra: dict[str, Any],
    ) -> Any:
        if self.closed:
            raise RuntimeError("FakeAsyncOpenAI client is already closed")

        recorded = RecordedLLMRequest(
            model=model,
            messages=deepcopy(list(messages)),
            tools=deepcopy(tools),
            extra=deepcopy(extra),
        )
        self.requests.append(recorded)
        if self._on_request is not None:
            self._on_request(recorded)

        if self._responder is not None:
            result = self._responder(recorded)
            if inspect.isawaitable(result):
                return await result
            return result

        return _pop_queue_item(self._queue)

    async def close(self) -> None:
        """Mark the fake client closed and count close invocations."""
        self.closed = True
        self.close_count += 1


class FakeOpenAIConstructor:
    """Factory/recorder for patching backend.llm.client.AsyncOpenAI."""

    def __init__(self, responses: Iterable[Any] | Callable[..., Any] = ()) -> None:
        self._responder = responses if callable(responses) else None
        self._queue: deque[Any] = deque() if callable(responses) else deque(responses)
        self.clients: list[FakeAsyncOpenAI] = []
        self.init_calls: list[dict[str, Any]] = []
        self.requests: list[RecordedLLMRequest] = []

    def enqueue(self, *items: Any) -> None:
        """Append additional scripted responses shared across created clients."""
        if self._responder is not None:
            raise TypeError("Cannot enqueue responses when using a callable responder")
        self._queue.extend(items)

    @property
    def all_closed(self) -> bool:
        """Return True if at least one client was created and all were closed."""
        return bool(self.clients) and all(client.closed for client in self.clients)

    def __call__(self, *args: Any, **kwargs: Any) -> FakeAsyncOpenAI:
        self.init_calls.append({"args": args, **kwargs})
        client_kwargs = dict(kwargs)
        if args and "api_key" not in client_kwargs:
            client_kwargs["api_key"] = args[0]

        client = FakeAsyncOpenAI(
            self._responder if self._responder is not None else (),
            _shared_queue=None if self._responder is not None else self._queue,
            _on_request=self.requests.append,
            **client_kwargs,
        )
        self.clients.append(client)
        return client


@contextmanager
def patch_async_openai(responses: Iterable[Any] | Callable[..., Any] = ()):
    """Patch backend.llm.client.AsyncOpenAI with a FakeOpenAIConstructor."""
    import backend.llm.client

    constructor = FakeOpenAIConstructor(responses)
    with patch.object(backend.llm.client, "AsyncOpenAI", constructor):
        yield constructor
