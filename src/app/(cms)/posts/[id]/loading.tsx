// Shown instantly while the server loads the page
export default function Loading() {
  return (
    <div role="status" aria-label="Loading editor" className="space-y-4 animate-pulse motion-reduce:animate-none">
      <div className="h-8 w-64 rounded-xl bg-neutral-200" />
      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <div className="space-y-4">
      <div className="h-32 w-full rounded-xl bg-neutral-200" />
      <div className="h-12 w-full rounded-xl bg-neutral-200" />
      <div className="h-96 w-full rounded-xl bg-neutral-200" />
        </div>
      <div className="h-96 w-full rounded-xl bg-neutral-200" />
      </div>
    </div>
  );
}
