import axios from "axios";

export type Language = "c" | "cpp" | "python";

export interface Range {
  min: number;
  default: number;
  max: number;
}

export interface Limits {
  timeout_seconds: number;
  cpu_seconds: number; // 0 = same as timeout_seconds
  memory_mb: number;
}

export interface RunResult {
  stdout: string;
  stderr: string;
  exit_code: number;
  execution_time: number; // seconds
  memory_usage: number; // KiB
  timed_out: boolean;
  memory_exceeded: boolean;
  backend: string;
  error: string | null;
}

export interface SandboxLimits {
  available: boolean;
  languages: Language[];
  timeout_seconds: Range;
  cpu_seconds: Range;
  memory_mb: Range;
  max_code_bytes: number;
}

export interface LogEntry extends Limits, Omit<RunResult, "stdout" | "stderr"> {
  timestamp: string;
  language: string;
}

export const api = axios.create({ baseURL: import.meta.env.VITE_API_URL ?? "/api" });

// POST /sandbox/run (compile + run happen inside this one request)
export async function runCode(payload: { language: Language; code: string } & Limits) {
  const { data } = await api.post<RunResult>("/sandbox/run", payload, { timeout: 65_000 });
  return data;
}

// GET /sandbox/limits
export async function fetchLimits() {
  const { data } = await api.get<SandboxLimits>("/sandbox/limits", { timeout: 15_000 });
  return data;
}

// GET /sandbox/logs
export async function fetchLogs(limit = 50) {
  const { data } = await api.get<{ logs: LogEntry[] }>("/sandbox/logs", { params: { limit }, timeout: 15_000 });
  return data.logs;
}

// POST /sessions
export async function createSession() {
  const { data } = await api.post<{ session_id: string }>("/sessions", undefined, { timeout: 15_000 });
  return data.session_id;
}

// POST /sessions/{id}/messages (local models can be slow)
export async function sendMessage(sessionId: string, message: string) {
  const { data } = await api.post<{ session_id: string; answer: string }>(
    `/sessions/${sessionId}/messages`,
    { message },
    { timeout: 600_000 },
  );
  return data.answer;
}

export function getErrorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    // FastAPI puts errors in detail: a string, or a list for validation errors
    const detail = err.response?.data?.detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail)) return detail.map((d) => d.msg).join(", ");
    return err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}
