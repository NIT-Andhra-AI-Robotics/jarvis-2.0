import type { Limits, SandboxLimits } from "@/lib/api";

const FIELDS = [
  { key: "timeout_seconds", label: "Timeout (s)" },
  { key: "cpu_seconds", label: "CPU (s, 0 = timeout)" },
  { key: "memory_mb", label: "Memory (MB)" },
] as const;

interface Props {
  value: Limits;
  ranges: SandboxLimits;
  onChange: (value: Limits) => void;
}

export function LimitsBar({ value, ranges, onChange }: Props) {
  return (
    <div className="flex flex-wrap items-center gap-4 text-sm text-muted-foreground">
      {FIELDS.map(({ key, label }) => (
        <label key={key} className="flex items-center gap-2">
          {label}
          <input
            type="number"
            min={ranges[key].min}
            max={ranges[key].max}
            value={value[key]}
            onChange={(e) => onChange({ ...value, [key]: Number(e.target.value) })}
            // keep the value inside the server's allowed range
            onBlur={() => {
              const { min, max } = ranges[key];
              onChange({ ...value, [key]: Math.min(max, Math.max(min, Math.round(value[key]))) });
            }}
            className="h-8 w-20 rounded-md border bg-card px-2 font-mono text-foreground"
          />
        </label>
      ))}
    </div>
  );
}
