export function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-full items-center justify-center rounded border border-dashed border-control p-8 text-sm text-subtle-foreground">
      {message}
    </div>
  );
}
