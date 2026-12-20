import { useMutation, useQuery } from "@tanstack/react-query";//Manage Communication with api
import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchExecution,
  getErrorMessage,
  isTerminal,
  streamExecution,
  submitExecution,
  type ExecStatus,
  type Language,
} from "@/lib/api";

interface RunVars {
  language: Language;
  code: string;
  stream: boolean;
}

export function useExecution() {
  const [id, setId] = useState<string | null>(null);//Stores execution id
  const [live, setLive] = useState({ stdout: "", stderr: "" });//Stores live output
  const [streamError, setStreamError] = useState<string | null>(null);//Stores error occur while receiving live output
  //AbortController helps cancel the old Stream
  const abortRef = useRef<AbortController | null>(null);
  //starts receiving live output
  const startStream = useCallback((execId: string) => {
    const ctrl = new AbortController();
    abortRef.current = ctrl;//stores controller in ref

    streamExecution(
      execId,
      //call back function that handles incoming output events
      (e) => {
        if (e.type === "stdout" || e.type === "stderr") {
          setLive((prev) => ({ ...prev, [e.type]: prev[e.type] + e.data }));
        }
      },
      ctrl.signal,
    ).catch((err) => {//if streaming fails, the error is stored
      if (!ctrl.signal.aborted) setStreamError(getErrorMessage(err));
    });
  }, []);
  //Submit the user's code to the execution backend
  const submit = useMutation({
    mutationFn: ({ language, code }: RunVars) => submitExecution({ language, code }),//receives user code
    onMutate: () => {
      abortRef.current?.abort();//cancels previous output stream
      setLive({ stdout: "", stderr: "" });//clears previous live output
      setStreamError(null);//clears previous streaming errors
      setId(null);//clears previous execution id
    },
    //onSucess runs after thee submission request succeeds
    onSuccess: ({ id: execId }, vars) => {
      setId(execId);
      if (vars.stream) startStream(execId);
    },
  });

  // Polls until the execution reaches a terminal state; also supplies final stats
  const status = useQuery({
    queryKey: ["execution", id],
    queryFn: () => fetchExecution(id!),
    enabled: !!id,
    refetchInterval: (q) => (isTerminal(q.state.data?.status) ? false : 800),
  });

  useEffect(() => () => abortRef.current?.abort(), []);

  const result = status.data;
  const finished = isTerminal(result?.status);
  const currentStatus: ExecStatus | "idle" = result?.status ?? (submit.isPending || id ? "queued" : "idle");

  return {
    run: submit.mutate,
    isRunning: submit.isPending || (!!id && !finished && !status.isError),
    status: currentStatus,
    // Stdout and Stderr shows live results
    stdout: finished ? result!.stdout : live.stdout || result?.stdout || "",
    stderr: finished ? result!.stderr : live.stderr || result?.stderr || "",
    exitCode: result?.exitCode ?? null,
    durationMs: result?.durationMs ?? null,
    memoryKb: result?.memoryKb ?? null,
    generatedCode: result?.generatedCode ?? null,
    error:
      (submit.error && getErrorMessage(submit.error)) ||
      (status.error && getErrorMessage(status.error)) ||
      streamError,
  };
}
