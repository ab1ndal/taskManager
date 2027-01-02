export default function Loading() {
  return (
    <main aria-busy="true">
      <div className="h-72 bg-(--color-surface-sunken)" />
      <div className="mx-auto w-full max-w-6xl px-4 py-5 space-y-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-12 rounded-sm bg-(--color-surface)" />
        ))}
      </div>
    </main>
  );
}
