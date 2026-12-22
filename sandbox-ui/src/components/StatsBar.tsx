import { CheckCircle2, CircleAlert, Clock, Loader2, MemoryStick, TimerOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ExecStatus } from "@/hooks/useExecution";
import { formatDuration, formatMemory } from "@/lib/utils";

interface Props {
  status: ExecStatus;
  backend: string | null;
  durationMs: number | null;
  memoryKb: number | null;
  exitCode: number | null;
  error: string | null;
}

const STATUS = {
  idle: { label: "Ready", tone: "neutral", icon: null },
  running: { label: "Running", tone: "info", icon: Loader2 },
  completed: { label: "Completed", tone: "success", icon: CheckCircle2 },
  failed: { label: "Failed", tone: "destructive", icon: CircleAlert },
  timeout: { label: "Timed out", tone: "destructive", icon: TimerOff },
  memory: { label: "Out of memory", tone: "destructive", icon: CircleAlert },
} as const;

export function StatsBar({ status, durationMs, memoryKb, exitCode, backend, error }: Props) {
  const s = STATUS[status];
  const Icon = s.icon;
  const spinning = status === "running";

  return (
    <footer className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t bg-card px-4 py-2.5 text-sm" aria-live="polite">
      <Badge tone={s.tone}>
        {Icon && <Icon className={`size-3.5 ${spinning ? "animate-spin" : ""}`} />}
        {s.label}
      </Badge>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Clock className="size-4" /> Time <b className="font-mono font-medium text-foreground">{formatDuration(durationMs)}</b>
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <MemoryStick className="size-4" /> Memory <b className="font-mono font-medium text-foreground">{formatMemory(memoryKb)}</b>
      </span>
      {exitCode != null && (
        <span className="text-muted-foreground">
          Exit code <b className="font-mono font-medium text-foreground">{exitCode}</b>
        </span>
      )}
      {backend && (
        <span className={backend === "local" ? "text-warning" : "text-muted-foreground"}>
          {backend === "local" ? "Ran on the server host without isolation" : `Sandbox: ${backend}`}
        </span>
      )}
      {error && <span className="ml-auto text-destructive">{error}</span>}
    </footer>
  );
}
