import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  title: "stdout" | "stderr";
  text: string;
  emptyHint: string;
  className?: string;
}

export function OutputPanel({ title, text, emptyHint, className }: Props) {
  const bodyRef = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const isErr = title === "stderr";
  const lines = text ? text.replace(/\n$/, "").split("\n").length : 0;

  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [text]);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <section
      aria-label={title}
      className={cn("flex min-h-0 flex-col overflow-hidden rounded-lg border bg-card", className)}
    >
      <header className="flex h-10 items-center justify-between border-b px-3">
        <div className="flex items-center gap-2 text-sm font-medium">
          <span
            className={cn("size-2 rounded-full", text ? (isErr ? "bg-destructive" : "bg-success") : "bg-border")}
          />
          {title}
          {lines > 0 && <span className="text-xs font-normal text-muted-foreground">{lines} lines</span>}
        </div>
        <Button variant="ghost" size="icon" onClick={copy} disabled={!text} aria-label={`Copy ${title}`}>
          {copied ? <Check /> : <Copy />}
        </Button>
      </header>
      <pre
        ref={bodyRef}
        tabIndex={0}
        className={cn(
          "min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[13px] leading-relaxed",
          isErr ? "text-destructive" : "text-foreground",
        )}
      >
        {text || <span className="text-muted-foreground">{emptyHint}</span>}
      </pre>
    </section>
  );
}
