import { useMutation, useQueryClient } from "@tanstack/react-query";
import { getErrorMessage, runCode, type RunResult } from "@/lib/api";

export type ExecStatus = "idle" | "running" | "completed" | "failed" | "timeout" | "memory";

export function statusOf(r: Pick<RunResult, "timed_out" | "memory_exceeded" | "exit_code" | "error">): ExecStatus {
  if (r.timed_out) return "timeout";
  if (r.memory_exceeded) return "memory";
  return r.exit_code === 0 && !r.error ? "completed" : "failed";
}

export function useExecution() {
  const queryClient = useQueryClient();
  const submit = useMutation({
    mutationFn: runCode,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["logs"] }),
  });

  const result = submit.data;
  const status: ExecStatus = submit.isPending ? "running" : result ? statusOf(result) : "idle";

  return {
    run: submit.mutate,
    isRunning: submit.isPending,
    status,
    stdout: result?.stdout ?? "",
    stderr: result?.stderr ?? "",
    exitCode: result?.exit_code ?? null,
    durationMs: result ? result.execution_time * 1000 : null,
    memoryKb: result?.memory_usage ?? null,
    backend: result?.backend ?? null,
    error: submit.error ? getErrorMessage(submit.error) : null,
  };
}
