import axios from "axios";

export type Language = "c"|"cpp"|"java"|"python" | "javascript" | "typescript";
export type ExecStatus = "queued" | "running" | "completed" | "failed" | "timeout";

export interface ExecutionResult {
  id: string;
  status: ExecStatus;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  durationMs: number | null;
  memoryKb: number | null;
  generatedCode?: string | null;
}

export type StreamEvent =
  | { type: "stdout" | "stderr"; data: string }
  | { type: "status"; status: ExecStatus };

export const BASE_URL: string = import.meta.env.VITE_API_URL ?? "/api";

export const api = axios.create({ baseURL: BASE_URL, timeout: 15_000 });

export const TERMINAL: ExecStatus[] = ["completed", "failed", "timeout"];
export const isTerminal = (s?: ExecStatus) => !!s && TERMINAL.includes(s);

export async function submitExecution(payload: { language: Language; code: string }) {
  //submits code to backend
  const { data } = await api.post<{ id: string }>("/executions", payload);
  return data;
}

export async function fetchExecution(id: string) {
  //retrieves execution details from backend
  const { data } = await api.get<ExecutionResult>(`/executions/${id}`);
  return data;
}

export function getErrorMessage(err: unknown): string {
  //convert different error types to readable messages
  if (axios.isAxiosError(err)) {
    return err.response?.data?.message ?? err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong";
}

export async function streamExecution(
  //application receives live output
  id: string,
  onEvent: (event: StreamEvent) => void,
  signal: AbortSignal,
) {
  const res = await fetch(`${BASE_URL}/executions/${id}/stream`, { signal });
  if (!res.ok || !res.body) throw new Error(`Stream failed (${res.status})`);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";//buffer storing incoming text
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += value;
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line) as StreamEvent);//ui update
    }
  }
}
