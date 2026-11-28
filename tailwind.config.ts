import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#1c1915",
        paper: "#efeae2",
        card: "#fbf8f3",
        line: "#e4d9cb",
        espresso: "#231f1b",
        brass: "#a87432",
        moss: "#2b6b5d",
        clay: "#9c4638",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      boxShadow: {
        card: "0 1px 0 rgba(48, 36, 22, 0.04), 0 10px 30px rgba(48, 36, 22, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
