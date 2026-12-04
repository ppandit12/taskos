/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "sans-serif"] },
      colors: {
        ink: { DEFAULT: "#16202c", muted: "#5b6776" },
        line: "#dfe3e8",
        brand: { DEFAULT: "#2d5a87", soft: "#e8f0f8" },
      },
    },
  },
  plugins: [],
};
