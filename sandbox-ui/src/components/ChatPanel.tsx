import { useMutation } from "@tanstack/react-query";
import axios from "axios";
import { Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createSession, getErrorMessage, sendMessage, type Language } from "@/lib/api";
import { cn } from "@/lib/utils";

interface Message {
  role: "user" | "assistant";
  text: string;
}

const ALIASES: Record<string, Language> = { python: "python", py: "python", python3: "python", c: "c", cpp: "cpp", "c++": "cpp" };

interface Props {
  onUseCode: (language: Language, code: string) => void;
}

export function ChatPanel({ onUseCode }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const session = useRef<string | null>(null);

  const chat = useMutation({
    mutationFn: async (text: string) => {
      session.current ??= await createSession();
      try {
        return await sendMessage(session.current, text);
      } catch (err) {
        // the server database was reset: start a new session and retry once
        if (!axios.isAxiosError(err) || err.response?.status !== 404) throw err;
        session.current = await createSession();
        return sendMessage(session.current, text);
      }
    },
    onSuccess: (answer) => setMessages((m) => [...m, { role: "assistant", text: answer }]),
    onError: (_err, text) => {
      // give the message back so it can be resent without a duplicate bubble
      setMessages((m) => m.slice(0, -1));
      setDraft(text);
    },
  });

  const send = () => {
    const text = draft.trim();
    if (!text || chat.isPending) return;
    setMessages((m) => [...m, { role: "user", text }]);
    setDraft("");
    chat.mutate(text);
  };

  const newChat = () => {
    session.current = null;
    setMessages([]);
    chat.reset();
  };

  // splits an answer on ``` fences: odd indexes are code blocks
  const render = (text: string) =>
    text.split("```").map((part, i) => {
      if (i % 2 === 0) return <p key={i} className="whitespace-pre-wrap break-words">{part.trim()}</p>;
      const newline = part.indexOf("\n");
      const language = ALIASES[part.slice(0, newline).trim().toLowerCase()];
      const code = part.slice(newline + 1);
      return (
        <div key={i} className="my-2 rounded-md border bg-background">
          <pre className="overflow-x-auto p-3 font-mono text-[13px]">{code}</pre>
          {language && (
            <div className="border-t p-1">
              <Button variant="ghost" size="sm" onClick={() => onUseCode(language, code)}>
                Open in editor
              </Button>
            </div>
          )}
        </div>
      );
    });

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 p-3">
      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={newChat} disabled={chat.isPending}>
          New chat
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto" aria-live="polite">
        {!messages.length && <p className="text-muted-foreground">Ask Jarvis a question, or ask it to write some Python, C or C++.</p>}
        {messages.map((m, i) => (
          <div key={i} className={cn("rounded-lg border p-3 text-sm", m.role === "user" ? "ml-10 bg-muted" : "mr-10 bg-card")}>
            {render(m.text)}
          </div>
        ))}
        {chat.isPending && (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Jarvis is replying
          </p>
        )}
        {chat.error && <p className="text-sm text-destructive">{getErrorMessage(chat.error)}</p>}
      </div>
      <div className="flex gap-2">
        <textarea
          rows={2}
          value={draft}
          aria-label="Message"
          placeholder="Message Jarvis (Enter to send, Shift+Enter for a new line)"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          className="flex-1 resize-none rounded-md border bg-card p-2 text-sm"
        />
        <Button onClick={send} disabled={!draft.trim() || chat.isPending}>Send</Button>
      </div>
    </div>
  );
}
