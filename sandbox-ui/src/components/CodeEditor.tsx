import Editor, { type BeforeMount, type OnMount } from "@monaco-editor/react";
import { Loader2 } from "lucide-react";
import { useRef } from "react";
import type { Language } from "@/lib/api";

const THEME = "sandbox-dark";

const defineTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme(THEME, {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "6b7385", fontStyle: "italic" },
      { token: "keyword", foreground: "8ab4f8" },
      { token: "string", foreground: "9fd8b0" },
      { token: "number", foreground: "f2c27a" },
    ],
    colors: {
      "editor.background": "#171b23",
      "editor.lineHighlightBackground": "#1d222c",
      "editorLineNumber.foreground": "#4b5262",
      "editorGutter.background": "#171b23",
      "editor.selectionBackground": "#2f4a7a80",
    },
  });
};
//Properties are values passed from a parent component(app.tsx) to a child component(codeeditor.tsx)
interface Props {
  language: Language;
  value: string;
  onChange?: (value: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  className?: string;
}
//Exports react functional Component
export function CodeEditor({ language, value, onChange, onRun, readOnly, className }: Props) {
  const runRef = useRef(onRun);//useref creates an object that stores a value in its .current
  runRef.current = onRun;
  //keyboard shortcut(Ctrl+Enter to run code) 
  const handleMount: OnMount = (editor, monaco) => {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => runRef.current?.());
  };

  return (
    <div className={className}>
      <Editor
        height="100%"
        language={language}
        value={value}
        theme={THEME}
        beforeMount={defineTheme}
        onMount={handleMount}
        //Updated code is sent back to App.tsx
        onChange={(v) => onChange?.(v ?? "")}
        //this displays rotating loader when monaco editor is loading
        loading={<Loader2 className="size-5 animate-spin text-muted-foreground" />}
        options={{
          readOnly,
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: 13.5,
          lineHeight: 21,
          minimap: { enabled: false },
          padding: { top: 12, bottom: 12 },
          scrollBeyondLastLine: false,
          automaticLayout: true,
          tabSize: 2,
          renderLineHighlight: readOnly ? "none" : "line",
          smoothScrolling: true,
        }}
      />
    </div>
  );
}
