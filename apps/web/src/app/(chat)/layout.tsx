import { AppShell } from '@/components/layout/AppShell';

export default function ChatLayout({ children }: { children: React.ReactNode }) {
  // children은 빈 page — AppShell이 useParams()로 URL을 직접 읽음
  return (
    <>
      <AppShell />
      <div className="hidden">{children}</div>
    </>
  );
}
