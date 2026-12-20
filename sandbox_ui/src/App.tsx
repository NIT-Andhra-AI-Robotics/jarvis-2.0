import { Loader2, Play, Radio, Terminal } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/CodeEditor";
import { GeneratedCodePreview } from "@/components/GeneratedCodePreview";
import { OutputPanel } from "@/components/ExecutionConsole";
import { StatsBar } from "@/components/StatsBar";
import { Button } from "@/components/ui/button";
import { useExecution } from "@/hooks/useExecution";
import type { Language } from "@/lib/api";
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

  java: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello from Java!");
    }
}
`,
  python: `import sys, time

for i in range(3):
    print(f"step {i}")
    time.sleep(0.2)

print("something went wrong", file=sys.stderr)
`,
  javascript: `for (let i = 0; i < 3; i++) console.log("step", i);
console.error("something went wrong");
`,
  typescript: `const greet = (name: string): string => \`Hello, \${name}\`;
console.log(greet("sandbox"));
console.error("something went wrong");
`,
};

const LANGUAGES: Language[] = ["c","cpp","java","python", "javascript", "typescript"];
//export default makes this App component available for import by other files
export default function App() {
   //useState store info that can change
  const [language, setLanguage] = useState<Language>("c");//initially sets c a useState language  
  const [codes, setCodes] = useState<Record<Language, string>>(SAMPLES);//stores code seperately for each language
  const [stream, setStream] = useState(true);//live Output
  const exec = useExecution();

  const code = codes[language];
  const canRun = !exec.isRunning && code.trim().length > 0;
  const run = () => canRun && exec.run({ language, code, stream });

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      {/* Creates top navigation bar*/}
      <header className="flex flex-wrap items-center gap-3 border-b bg-card px-4 py-2.5">
        <div className="mr-auto flex items-center gap-2 font-semibold">
          <Terminal className="size-5 text-primary" />
          Sandbox
        </div>

        <div role="tablist" aria-label="Language" className="flex rounded-md border p-0.5">
          {/*language selection buttons*/}
          {LANGUAGES.map((l) => (
            <button
              key={l}
              role="tab"
              aria-selected={l === language}
              onClick={() => setLanguage(l)}
              className={cn(
                "rounded-sm px-3 py-1 text-sm capitalize transition-colors",
                l === language ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {l}
            </button>
          ))}
        </div>
        {/*Live Output button*/}
        <Button
          variant={stream ? "outline" : "ghost"}
          size="sm"
          aria-pressed={stream}
          onClick={() => setStream((s) => !s)}
          title="Show output as it is produced"
        >
          <Radio className={stream ? "text-success" : ""} /> Live output
        </Button>
        {/*Run button*/}
        <Button onClick={run} disabled={!canRun}>
          {exec.isRunning ? <Loader2 className="animate-spin" /> : <Play />}
          {exec.isRunning ? "Running" : "Run"}
          <kbd className="hidden rounded bg-primary-foreground/15 px-1.5 font-mono text-[11px] sm:inline">Ctrl ⏎</kbd>
        </Button>
      </header>
      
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
          {/*Display generated code preview*/}
          <GeneratedCodePreview code={exec.generatedCode} language={language} />
        </section>

        <section className="grid min-h-0 gap-3 lg:grid-rows-2">
          <OutputPanel title="stdout" text={exec.stdout} emptyHint="Output from print and console.log shows up here." className="h-56 lg:h-auto" />
          <OutputPanel title="stderr" text={exec.stderr} emptyHint="Errors and warnings show up here." className="h-56 lg:h-auto" />
        </section>
      </main>
      {/*sends execution related info to the statsbar component */}
      <StatsBar
        status={exec.status}
        durationMs={exec.durationMs}
        memoryKb={exec.memoryKb}
        exitCode={exec.exitCode}
        error={exec.error}
      />
    </div>
  );}
