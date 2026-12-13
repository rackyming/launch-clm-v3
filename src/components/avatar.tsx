const PALETTE = ["#E62129", "#6B777D", "#D97706", "#059669", "#9F1239", "#475569", "#C81920", "#A8141A"];

export function avatarColor(name: string) {
  const code = Array.from(name || "·").reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return PALETTE[code % PALETTE.length];
}

export function Avatar({ name, size = 28 }: { name: string; size?: number }) {
  const label = (name || "·").trim().slice(0, 1) || "·";
  return (
    <span
      className="inline-grid shrink-0 place-items-center rounded-full font-semibold text-white"
      style={{ width: size, height: size, background: avatarColor(name || label), fontSize: Math.max(11, Math.round(size * 0.42)) }}
      title={name}
      aria-hidden={name ? undefined : true}
    >
      {label}
    </span>
  );
}
