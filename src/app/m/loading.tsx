export default function ModuleLoading() {
  return (
    <div className="space-y-3">
      <div className="h-4 w-24 animate-pulse rounded bg-surface" />
      <div className="h-8 w-64 animate-pulse rounded bg-surface" />
      <div className="grid gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-20 animate-pulse rounded-xl bg-surface" />)}
      </div>
    </div>
  );
}
