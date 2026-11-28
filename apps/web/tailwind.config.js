/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        coastal: {
          bg: "#f3ece0",
          surface: "#ffffff",
          navy: "#14307a",
          border: "#e1d8c6",
          ink: "#1b2a22",
          muted: "#6b7468",
          green: "#1f7a4d",
          orange: "#d97a14",
          red: "#d4343a",
          yellow: "#fbe9a3"
        }
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"]
      }
    }
  },
  plugins: []
};
