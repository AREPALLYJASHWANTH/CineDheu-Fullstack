import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/app/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        background: "#08090D",
        "background-soft": "#0B0D13",
        surface: "#11131A",
        "surface-variant": "#181B25",
        "surface-elevated": "#20232F",
        primary: {
          DEFAULT: "#E50936",
          bright: "#FF2D55",
          dark: "#B3062A",
          foreground: "#FFFFFF"
        },
        foreground: "#FFFFFF",
        "secondary-text": "#A1A1AA",
        "tertiary-text": "#71717A",
        gold: {
          DEFAULT: "#FBBF24",
          dark: "#D97706",
          soft: "rgba(251, 191, 36, 0.14)"
        },
        green: {
          DEFAULT: "#10B981"
        },
        orange: {
          DEFAULT: "#F59E0B"
        },
        red: {
          DEFAULT: "#EF4444"
        },
        border: "rgba(255, 255, 255, 0.08)",
        "border-strong": "rgba(255, 255, 255, 0.16)"
      },
      borderRadius: {
        card: "16px",
        lg: "20px",
        md: "12px",
        sm: "8px"
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "-apple-system", "sans-serif"],
        display: ["Plus Jakarta Sans", "Inter", "system-ui", "sans-serif"]
      },
      transitionDuration: {
        fast: "150ms",
        med: "240ms"
      }
    }
  },
  plugins: [require("tailwindcss-animate")]
};

export default config;
