import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"IBM Plex Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
      colors: {
        background: token("background"),
        foreground: token("foreground"),
        card: token("card"),
        border: token("border"),
        muted: token("muted"),
        "muted-foreground": token("muted-foreground"),
        primary: token("primary"),
        "primary-foreground": token("primary-foreground"),
        success: token("success"),
        destructive: token("destructive"),
        warning: token("warning"),
        ring: token("primary"),
      },
      borderRadius: { lg: "0.625rem", md: "0.4rem", sm: "0.25rem" },
    },
  },
  plugins: [animate],
} satisfies Config;
