export default function Loading() {
  return (
    <div className="space-y-3 p-6">
      <div className="h-6 w-40 animate-pulse rounded bg-surface" />
      <div className="grid gap-3 md:grid-cols-3">
        <div className="h-24 animate-pulse rounded-xl bg-surface" />
        <div className="h-24 animate-pulse rounded-xl bg-surface" />
        <div className="h-24 animate-pulse rounded-xl bg-surface" />
      </div>
      <div className="h-40 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}
