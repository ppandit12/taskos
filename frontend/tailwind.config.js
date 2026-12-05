/** @type {import('tailwindcss').Config} */
// "Calm workshop" design system (blueprint Section 11).
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Inter", "Segoe UI Variable", "Segoe UI", "system-ui", "sans-serif"],
        hand: ["Kalam", "Segoe Print", "Ink Free", "cursive"],
        mono: ["JetBrains Mono", "Cascadia Mono", "Consolas", "monospace"],
      },
      colors: {
        paper: "#FAF8F4",
        rail: "#F5F3EE",
        card: "#FFFFFF",
        ink: { DEFAULT: "#1F1E1B", muted: "#6B6760", faint: "#9C978D" },
        line: { DEFAULT: "#E8E4DC", strong: "#D6D1C7" },
        accent: { DEFAULT: "#4A55C9", hover: "#3E48B3", soft: "#EEF0FB" },
        ready: { DEFAULT: "#2F7D4F", soft: "#E5F2EA" },
        fixing: { DEFAULT: "#B26B00", soft: "#FBF1DE" },
        problem: { DEFAULT: "#C2412D", soft: "#FBE9E5" },
        waiting: { DEFAULT: "#6B6760", soft: "#F0EEE9" },
      },
      boxShadow: {
        card: "0 1px 2px rgba(31,30,27,0.04)",
        pop: "0 10px 30px rgba(31,30,27,0.14)",
      },
      borderRadius: { card: "10px" },
    },
  },
  plugins: [],
};
