import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: {
          DEFAULT: "#1E2229",
          deep: "#1E2229",
          mid: "#2A303B",
          line: "#2D333F",
        },
        action: "#1F2329",
        canvas: "#F5F6F8",
        ink: "#1F2329",
        muted: "#4E5969",
        faint: "#86909C",
        grey: "#6B777D",
        line: "#E5E7EB",
        brand: {
          DEFAULT: "#E62129",
          hover: "#C81920",
          press: "#A8141A",
          tint: "#F3F4F6",
          soft: "#F3F4F6",
          line: "#D1D5DB",
        },
        sidebar: {
          DEFAULT: "#1E2229",
          hover: "#2A303B",
          active: "#2D333F",
          text: "#C9CDD4",
          title: "#86909C",
        },
        risk: {
          high: "#DC2626",
          mid: "#D97706",
          low: "#059669",
        },
        progress: {
          DEFAULT: "#2563EB",
          text: "#1D4ED8",
          tint: "#EFF6FF",
          line: "#BFDBFE",
        },
        ok: {
          DEFAULT: "#059669",
          tint: "#ECFDF5",
          line: "#A7F3D0",
        },
        warn: {
          DEFAULT: "#D97706",
          text: "#B45309",
          tint: "#FFFBEB",
          line: "#FDE68A",
        },
        danger: {
          DEFAULT: "#DC2626",
          text: "#B91C1C",
          tint: "#FEF2F2",
          line: "#FCA5A5",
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
