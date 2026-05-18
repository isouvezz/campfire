export function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded border border-dashed border-zinc-700 p-8 text-sm text-zinc-500">
      {message}
    </div>
  );
}
