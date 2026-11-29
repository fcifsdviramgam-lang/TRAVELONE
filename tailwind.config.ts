import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        cos: {
          azure: "#0066FF",
          sky: "#38BDF8",
          teal: "#06B6D4",
          emerald: "#10B981",
          coral: "#FF5C5C",
          violet: "#7C3AED",
          mist: "#F2F5FA",
          obsidian: "#050811",
        },
      },
      borderRadius: {
        squircle: "1.375rem",
        glass: "1.75rem",
      },
      boxShadow: {
        "cos-soft": "0 10px 30px -12px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)",
        "cos-float": "0 24px 52px -16px rgba(15, 23, 42, 0.16), 0 4px 14px -2px var(--cos-accent-glow)",
        "cos-glow": "0 10px 26px -8px var(--cos-accent-glow)",
      },
      transitionTimingFunction: {
        spring: "cubic-bezier(0.22, 1, 0.36, 1)",
        bounce: "cubic-bezier(0.34, 1.56, 0.64, 1)",
      },
      animation: {
        "cos-enter": "cosEnter 420ms cubic-bezier(0.22, 1, 0.36, 1) both",
        "cos-pop": "cosPop 300ms cubic-bezier(0.34, 1.56, 0.64, 1) both",
        "cos-aurora": "cosAurora 18s ease-in-out infinite alternate",
        "cos-shimmer": "cosShimmer 2.2s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
