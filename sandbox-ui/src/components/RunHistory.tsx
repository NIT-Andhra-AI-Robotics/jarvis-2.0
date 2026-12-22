import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { statusOf } from "@/hooks/useExecution";
import { fetchLogs, getErrorMessage } from "@/lib/api";
import { formatDuration, formatMemory } from "@/lib/utils";

export function RunHistory() {
  const logs = useQuery({ queryKey: ["logs"], queryFn: () => fetchLogs(50) });

  return (
    <div className="min-h-0 flex-1 overflow-auto p-3">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Last 50 runs</h2>
        <Button variant="outline" size="sm" onClick={() => logs.refetch()} disabled={logs.isFetching}>
          Refresh
        </Button>
      </div>
      {logs.error && <p className="text-destructive">{getErrorMessage(logs.error)}</p>}
      {logs.isPending && <p className="text-muted-foreground">Loading runs</p>}
      {logs.data?.length === 0 && <p className="text-muted-foreground">No runs yet. Run some code to see it here.</p>}
      {!!logs.data?.length && (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <table className="w-full whitespace-nowrap text-left text-sm">
            <thead className="border-b text-muted-foreground">
              <tr>
                {["When", "Language", "Status", "Exit", "Time", "Memory", "Backend"].map((h) => (
                  <th key={h} className="px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="font-mono text-[13px]">
              {logs.data.map((l, i) => (
                <tr key={`${l.timestamp}-${i}`} className="border-b last:border-0">
                  <td className="px-3 py-2">{new Date(l.timestamp).toLocaleString()}</td>
                  <td className="px-3 py-2">{l.language}</td>
                  <td className="px-3 py-2">{statusOf(l)}</td>
                  <td className="px-3 py-2">{l.exit_code}</td>
                  <td className="px-3 py-2">{formatDuration(l.execution_time * 1000)}</td>
                  <td className="px-3 py-2">{formatMemory(l.memory_usage)}</td>
                  <td className="px-3 py-2">{l.backend}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
