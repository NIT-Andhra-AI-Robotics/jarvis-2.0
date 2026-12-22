// Mock of the FastAPI backend for UI work without Python. Uses the same port (8001).
import http from "node:http";

const logs = [];
const range = (min, def, max) => ({ min, default: def, max });

http
  .createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const route = `${req.method} ${pathname}`;
    let raw = "";
    for await (const c of req) raw += c;
    const send = (body, code = 200) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (route === "GET /sandbox/limits")
      return send({ available: true, languages: ["python", "cpp", "c"], timeout_seconds: range(1, 5, 30), cpu_seconds: range(0, 0, 30), memory_mb: range(16, 128, 1024), max_code_bytes: 65536 });
    if (route === "GET /sandbox/logs") return send({ logs });
    if (route === "POST /sandbox/run") {
      const { code, ...request } = JSON.parse(raw);
      const result = { exit_code: 0, execution_time: 0.12, memory_usage: 18000, timed_out: false, memory_exceeded: false, backend: "mock", error: null };
      logs.unshift({ timestamp: new Date().toISOString(), ...request, ...result });
      return send({ stdout: "mock output (nothing was executed)\n", stderr: "", ...result });
    }
    if (route === "POST /sessions") return send({ session_id: "mock-session" });
    if (req.method === "POST" && /^\/sessions\/[^/]+\/messages$/.test(pathname))
      return send({ session_id: "mock-session", answer: "Mock reply:\n```python\nprint('hello from chat')\n```" });
    send({ detail: "Not Found" }, 404);
  })
  .listen(8001, () => console.log("Mock backend on http://127.0.0.1:8001"));
