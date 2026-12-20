import { ChevronDown, FileCode2 } from "lucide-react";
import { useState } from "react";
import { CodeEditor } from "@/components/CodeEditor";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { Language } from "@/lib/api";
import { cn } from "@/lib/utils";

export function GeneratedCodePreview({ code, language }: { code: string | null; language: Language }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="overflow-hidden rounded-lg border bg-card">
      <CollapsibleTrigger className="flex h-10 w-full items-center justify-between px-3 text-sm font-medium hover:bg-muted/60">
        <span className="flex items-center gap-2">
          <FileCode2 className="size-4 text-muted-foreground" />
          Generated code
          {!code && <span className="text-xs font-normal text-muted-foreground">Appears after a run</span>}
        </span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent className="border-t">
        {code ? (
          <CodeEditor language={language} value={code} readOnly className="h-56" />
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Run your code to see what the server executed.</p>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}
