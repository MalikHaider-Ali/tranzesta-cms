// Shown instantly while the server loads the page
export default function Loading() {
  return (
    <div role="status" aria-label="Loading blog posts" className="space-y-4 animate-pulse motion-reduce:animate-none">
      <div className="h-8 w-48 rounded-xl bg-neutral-200" />
      <div className="h-16 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
      <div className="h-14 w-full rounded-xl bg-neutral-200" />
    </div>
  );
}
