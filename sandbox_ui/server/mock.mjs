// mock backend (listens on :8787)
import http from "node:http";

const runs = new Map();
let counter = 0;
const json = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

http
  .createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    const [, , , id, tail] = pathname.split("/"); // /api/executions/:id/stream

    if (req.method === "POST" && pathname === "/api/executions") {
      let raw = "";
      for await (const c of req) raw += c;
      const { language, code } = JSON.parse(raw);
      const runId = String(++counter);
      const startedAt = Date.now();
      const run = {
        id: runId, status: "running", stdout: "", stderr: "", exitCode: null,
        durationMs: null, memoryKb: null, chunks: [],
        generatedCode: `# generated for ${language}\n${code}`,
      };
      runs.set(runId, run);
      const steps = [["stdout", "step 0\n"], ["stdout", "step 1\n"], ["stderr", "warning: mock runner, nothing was executed\n"], ["stdout", "step 2\n"]];
      steps.forEach(([type, data], i) =>
        setTimeout(() => { run[type] += data; run.chunks.push({ type, data }); }, 400 * (i + 1)));
      setTimeout(() => {
        Object.assign(run, { status: "completed", exitCode: 0, durationMs: Date.now() - startedAt, memoryKb: 18000 + Math.floor(Math.random() * 6000) });
      }, 400 * (steps.length + 1));
      return json(res, 202, { id: runId });
    }

    const run = runs.get(id);
    if (req.method === "GET" && id && !run) return json(res, 404, { message: "Execution not found" });

    if (req.method === "GET" && run && !tail) {
      const { chunks, ...body } = run;
      return json(res, 200, body);
    }

    if (req.method === "GET" && run && tail === "stream") {
      res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-cache" });
      let i = 0;
      const timer = setInterval(() => {
        while (i < run.chunks.length) res.write(JSON.stringify(run.chunks[i++]) + "\n");
        if (run.status !== "running") { clearInterval(timer); res.end(); }
      }, 100);
      req.on("close", () => clearInterval(timer));
      return;
    }
    json(res, 404, { message: "Not found" });
  })
  .listen(8787, () => console.log("Mock sandbox API on http://localhost:8787"));
