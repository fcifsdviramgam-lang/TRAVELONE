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
          azureDark: "#0052CC",
          mist: "#F3F6FB",
          obsidian: "#060913",
        },
      },
      borderRadius: {
        squircle: "1.375rem", // 22px continuous-feel squircle
        glass: "1.625rem",    // 26px outer container radius
      },
      boxShadow: {
        "cos-soft": "0 10px 30px -12px rgba(15, 23, 42, 0.08), 0 2px 6px -1px rgba(15, 23, 42, 0.04)",
        "cos-float": "0 20px 44px -16px rgba(15, 23, 42, 0.14), 0 4px 12px -2px rgba(0, 102, 255, 0.08)",
        "cos-glow": "0 10px 24px -8px rgba(0, 102, 255, 0.42)",
      },
      transitionTimingFunction: {
        spring: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
    },
  },
  plugins: [],
};

export default config;
