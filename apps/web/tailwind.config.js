/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Maps to the CSS variables in src/styles/tokens.css.
        // Using `theme(colors.ink)` always reads from the variable so
        // we can theme later (light mode toggle, white-label) without
        // rewriting class lists.
        ink: "var(--ink)",
        bone: "var(--bone)",
        gold: {
          DEFAULT: "var(--gold)",
          deep: "var(--gold-deep)",
          glow: "var(--gold-glow)",
        },
        alert: "var(--alert)",
      },
      fontFamily: {
        // Display: Anton (heavy condensed) — hooks, big numbers, CTA.
        // Editorial: Fraunces italic — labels, taglines.
        // Body/UI: Manrope.
        // Mono: JetBrains Mono — timestamps, code.
        display: ["Anton", "Impact", "sans-serif"],
        editorial: ["'Fraunces'", "Georgia", "serif"],
        sans: ["Manrope", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "monospace"],
      },
      boxShadow: {
        // Hard-edge offset shadow — no blur, no opacity. The look.
        hard: "6px 6px 0 var(--ink)",
        "hard-sm": "3px 3px 0 var(--ink)",
        "hard-gold": "6px 6px 0 var(--gold)",
      },
      transitionTimingFunction: {
        // "Slam" overshoot — used for primary reveals and the score
        // counter on the Hook step. Keep this off generic hovers.
        slam: "cubic-bezier(0.25, 1.6, 0.5, 1)",
      },
      animation: {
        "slide-in": "slide-in 0.35s cubic-bezier(0.25, 1.6, 0.5, 1) both",
        "fade-in-up": "fade-in-up 0.5s cubic-bezier(0.25, 1.6, 0.5, 1) both",
      },
      keyframes: {
        "slide-in": {
          "0%": { transform: "translateX(-12px)", opacity: "0" },
          "100%": { transform: "translateX(0)", opacity: "1" },
        },
        "fade-in-up": {
          "0%": { transform: "translateY(16px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
      },
    },
  },
  plugins: [],
};
