import { useQuery } from "@tanstack/react-query";
import { Loader2, Play, Terminal } from "lucide-react";
import { useState } from "react";
import { ChatPanel } from "@/components/ChatPanel";
import { CodeEditor } from "@/components/CodeEditor";
import { LimitsBar } from "@/components/LimitsBar";
import { RunHistory } from "@/components/RunHistory";
import { OutputPanel } from "@/components/ExecutionConsole";
import { StatsBar } from "@/components/StatsBar";
import { Button } from "@/components/ui/button";
import { useExecution } from "@/hooks/useExecution";
import { fetchLimits, getErrorMessage, type Language, type Limits } from "@/lib/api";
import { cn } from "@/lib/utils";
//Default code for each language
const SAMPLES: Record<Language, string> = {
  c: `#include <stdio.h>

  int main() {
      printf("Hello World!\\n");
      return 0;
  }
  `,

  cpp: `#include <iostream>
  using namespace std;

  int main() {
      cout << "Hello from C++!" << endl;
      return 0;
  }
  `,

  python: `import sys, time

for i in range(3):
    print(f"step {i}")
    time.sleep(0.2)

print("something went wrong", file=sys.stderr)
`,
};

const LANGUAGES: Language[] = ["c", "cpp", "python"];
const VIEWS = ["Code", "Chat", "History"] as const;
const LABELS: Record<Language, string> = { c: "C", cpp: "C++", python: "Python" };
//export default makes this App component available for import by other files
export default function App() {
   //useState store info that can change
  const [language, setLanguage] = useState<Language>("c");//initially sets c a useState language  
  const [codes, setCodes] = useState<Record<Language, string>>(SAMPLES);//stores code seperately for each language
  const [view, setView] = useState<(typeof VIEWS)[number]>("Code");
  const [custom, setCustom] = useState<Limits | null>(null); // null = server defaults
  const exec = useExecution();
  const server = useQuery({ queryKey: ["limits"], queryFn: fetchLimits });

  const limits: Limits = custom ?? {
    timeout_seconds: server.data?.timeout_seconds.default ?? 5,
    cpu_seconds: server.data?.cpu_seconds.default ?? 0,
    memory_mb: server.data?.memory_mb.default ?? 128,
  };
  const code = codes[language];
  const tooLong = !!server.data && new TextEncoder().encode(code).length > server.data.max_code_bytes;
  const canRun = !exec.isRunning && !!server.data?.available && !tooLong && code.trim().length > 0;
  const run = () => canRun && exec.run({ language, code, ...limits });
  const problem = server.error
    ? `Cannot reach the backend: ${getErrorMessage(server.error)}`
    : server.data && !server.data.available
      ? "The sandbox is unavailable. Start the MCP server, then retry."
      : tooLong
        ? "Code is larger than the server allows."
        : null;
  const openCode = (l: Language, c: string) => {
    setCodes((all) => ({ ...all, [l]: c }));
    setLanguage(l);
    setView("Code");
  };

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      {/* Creates top navigation bar*/}
      <header className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5">
        <div className="mr-auto flex items-center gap-2 font-semibold">
          <Terminal className="size-5 text-primary" />
          Sandbox
        </div>

        <nav className="flex gap-1">
          {VIEWS.map((v) => (
            <Button key={v} size="sm" variant={v === view ? "outline" : "ghost"} aria-pressed={v === view} onClick={() => setView(v)}>
              {v}
            </Button>
          ))}
        </nav>

        {view === "Code" && (
        <>
        <div role="tablist" aria-label="Language" className="flex rounded-md border p-0.5">
          {/*language selection buttons*/}
          {LANGUAGES.map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={l === language}
              onClick={() => setLanguage(l)}
              className={cn(
                "rounded-sm px-3 py-1 text-sm transition-colors",
                l === language ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {LABELS[l]}
            </button>
          ))}
        </div>
        {/*Run button*/}
        <Button onClick={run} disabled={!canRun}>
          {exec.isRunning ? <Loader2 className="animate-spin" /> : <Play />}
          {exec.isRunning ? "Running" : "Run"}
          <kbd className="hidden rounded bg-primary-foreground/15 px-1.5 font-mono text-[11px] sm:inline">Ctrl ⏎</kbd>
        </Button>
        </>
        )}
      </header>
      
      {view === "Code" && (
        <>
      {server.data && (
        <div className="px-3 pt-3">
          <LimitsBar value={limits} ranges={server.data} onChange={setCustom} />
        </div>
      )}
      {problem && (
        <div role="alert" className="flex items-center gap-3 px-3 pt-3 text-sm text-destructive">
          {problem}
          <Button variant="outline" size="sm" onClick={() => server.refetch()}>Retry</Button>
        </div>
      )}
      <main className="grid min-h-0 flex-1 gap-3 p-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="flex min-h-0 flex-col gap-3">
          <div className="min-h-[320px] flex-1 overflow-hidden rounded-lg border bg-card">
            <CodeEditor
              language={language}
              value={code}
              onChange={(v) => setCodes((c) => ({ ...c, [language]: v }))}
              onRun={run}
              className="h-full"
            />
          </div>
        </section>

        <section className="grid min-h-0 gap-3 lg:grid-rows-2">
          <OutputPanel title="stdout" text={exec.stdout} emptyHint="Output from print and printf shows up here." className="h-56 lg:h-auto" />
          <OutputPanel title="stderr" text={exec.stderr} emptyHint="Errors and warnings show up here." className="h-56 lg:h-auto" />
        </section>
      </main>
      {/*sends execution related info to the statsbar component */}
      <StatsBar
        status={exec.status}
        durationMs={exec.durationMs}
        memoryKb={exec.memoryKb}
        exitCode={exec.exitCode}
        backend={exec.backend}
        error={exec.error}
      />
        </>
      )}
      {/* chat stays mounted so switching views keeps the conversation */}
      <div className={view === "Chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
        <ChatPanel onUseCode={openCode} />
      </div>
      {view === "History" && <RunHistory />}
    </div>
  );}
