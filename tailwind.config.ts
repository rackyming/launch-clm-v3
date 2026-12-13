import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: "#0F2942",
          deep: "#0B1220",
          mid: "#173A5E",
          line: "#1E3A5F",
        },
        action: "#1677FF",
        canvas: "#F5F7FA",
        ink: "#0F172A",
        muted: "#64748B",
        line: "#E6ECF3",
        risk: {
          high: "#DC2626",
          mid: "#D97706",
          low: "#059669",
        },
      },
      fontFamily: {
        sans: [
          "WenQuanYi Micro Hei",
          "Noto Sans CJK SC",
          "PingFang SC",
          "Microsoft YaHei",
          "Source Han Sans SC",
          "sans-serif",
        ],
      },
      boxShadow: {
        card: "0 1px 2px rgba(15, 41, 66, 0.04), 0 8px 24px rgba(15, 41, 66, 0.04)",
      },
    },
  },
  plugins: [],
};

export default config;
