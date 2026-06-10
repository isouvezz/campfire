'use client';

import { memo, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import ReactMarkdown, { defaultUrlTransform } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize';
import rehypeHighlight from 'rehype-highlight';
import { useCustomEmojiCtx } from './CustomEmojiContext';
import { renderWithCustomEmoji } from '../lib/render-custom-emoji';
import type { CustomEmojiEntry } from '../lib/render-custom-emoji';

// 채널 멘션(channel:id)·사용자 멘션(mention:id)·그룹 멘션(group:id) 링크가 sanitize에 살아남도록 href 프로토콜 허용.
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  protocols: { ...defaultSchema.protocols, href: [...(defaultSchema.protocols?.['href'] ?? []), 'channel', 'mention', 'group'] },
};

interface MarkdownContentProps {
  content: string;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
}

export const MarkdownContent = memo(function MarkdownContent({ content, onUserMentionClick, onGroupMentionClick, onChannelMentionClick }: MarkdownContentProps) {
  const { map } = useCustomEmojiCtx();
  const router = useRouter();
  const rendered = useMemo(
    () => (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeSanitize, SANITIZE_SCHEMA], rehypeHighlight]}
        // react-markdown 기본 urlTransform이 channel:/mention:/group: 스킴을 빈 문자열로 제거하므로
        // 멘션 링크는 그대로 통과시키고 나머지는 기본 동작에 맡긴다.
        urlTransform={(url) => (url.startsWith('channel:') || url.startsWith('mention:') || url.startsWith('group:') ? url : defaultUrlTransform(url))}
        components={{
          // 코드 블록에 복사 버튼
          pre({ children }) {
            const preRef = { current: null as HTMLPreElement | null };
            const btnRef = { current: null as HTMLButtonElement | null };
            return (
              <div className="group/code relative my-1.5">
                <pre ref={(el) => { preRef.current = el; }} className="overflow-x-auto rounded-lg bg-code-bg p-3 text-xs">{children}</pre>
                <button
                  ref={(el) => { btnRef.current = el; }}
                  onClick={() => {
                    if (preRef.current) {
                      navigator.clipboard.writeText(preRef.current.textContent ?? '');
                      if (btnRef.current) {
                        btnRef.current.textContent = '복사됨';
                        setTimeout(() => { if (btnRef.current) btnRef.current.textContent = '복사'; }, 1500);
                      }
                    }
                  }}
                  className="absolute right-2 top-2 hidden rounded-md bg-control/80 px-2 py-1 text-[10px] text-hover-foreground backdrop-blur-sm transition-colors hover:bg-control-strong group-hover/code:block"
                >
                  복사
                </button>
              </div>
            );
          },
          code({ className, children }) {
            // ...props를 DOM에 spread하지 않음 — react-markdown의 hast `node` 등이 누수돼
            // <code node="[object Object]">처럼 잘못된 속성이 렌더되던 문제 방지.
            const isInline = !className;
            if (isInline) {
              return (
                <code className="rounded bg-hover px-1 py-0.5 text-xs text-orange-700 dark:text-orange-300">
                  {children}
                </code>
              );
            }
            return (
              <code className={className}>
                {children}
              </code>
            );
          },
          a({ href, children }) {
            if (href && href.startsWith('channel:')) {
              const channelId = href.slice('channel:'.length);
              return (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onChannelMentionClick?.(channelId); }}
                  className="cursor-pointer rounded bg-indigo-500/20 px-1 font-medium text-indigo-700 dark:text-indigo-300 transition-colors hover:bg-indigo-500/30 hover:text-indigo-800 dark:hover:text-indigo-200"
                >
                  {children}
                </button>
              );
            }
            if (href && href.startsWith('mention:')) {
              // 사용자 멘션 — 링크 텍스트(@전체닉네임)를 하나로 하이라이트. 클릭 시 잘리지 않은
              // 전체 이름으로 프로필 팝업(@ 제거). 공백·괄호 닉네임도 끊기지 않음.
              const text = String(Array.isArray(children) ? children.join('') : children ?? '');
              const name = text.replace(/^@/, '');
              return (
                <button
                  type="button"
                  onClick={(e) => { e.stopPropagation(); onUserMentionClick?.(name, e); }}
                  className="cursor-pointer rounded bg-blue-500/20 px-0.5 text-blue-700 dark:text-blue-400 transition-colors hover:bg-blue-500/30 hover:text-blue-800 dark:hover:text-blue-300"
                >
                  {children}
                </button>
              );
            }
            if (href && href.startsWith('group:')) {
              // 그룹 멘션 id 임베드 `[@@이름](group:id)` — 오렌지 칩으로 렌더. 레거시 @@slug와 동일 스타일.
              // 팝업 조회는 href의 id 토큰으로 — GroupMentionPopup이 id 또는 slug 둘 다 매칭한다.
              // (이름이 한글이면 slug와 다르므로 라벨이 아닌 id를 넘겨야 정확히 조회됨.)
              const groupId = href.slice('group:'.length);
              // 표시는 단일 `@`(유저 멘션과 일관). 저장 링크 텍스트는 `@@이름`이므로 선행 `@@`→`@`로 정규화.
              const rawText = typeof children === 'string' ? children : Array.isArray(children) ? children.join('') : '';
              const display = rawText.replace(/^@@/, '@');
              return (
                <GroupChip
                  display={display}
                  onClick={onGroupMentionClick ? (e) => { e.stopPropagation(); onGroupMentionClick(groupId, e); } : undefined}
                />
              );
            }
            // 앱 내부 링크(상대경로 /…)는 현재 창에서 SPA 라우팅 — target=_blank가 데스크톱 앱(Electron)에서
            // 새 창으로 열리던 문제(TASK-6269: 수강생 호출 DM의 "강의 입장하기") 방지. 외부 링크만 새 탭.
            if (href && href.startsWith('/') && !href.startsWith('//')) {
              const inAppHref = href;
              return (
                <a
                  href={inAppHref}
                  onClick={(e) => {
                    // 보조키(새 탭 의도)·중간클릭은 기본 동작 존중, 그 외엔 현재 창에서 라우팅.
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    e.stopPropagation();
                    router.push(inAppHref);
                  }}
                  className="break-words text-blue-700 dark:text-blue-400 underline hover:text-blue-800 dark:hover:text-blue-300"
                >
                  {children}
                </a>
              );
            }
            return (
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                // 긴 URL(공백 없는 토큰)이 모바일에서 줄바꿈 안 돼 가로로 뻗던 문제 → break-words로 폭 안에서 줄바꿈.
                className="break-words text-blue-700 dark:text-blue-400 underline hover:text-blue-800 dark:hover:text-blue-300"
              >
                {children}
              </a>
            );
          },
          p({ children }) {
            // @멘션 하이라이트 + 클릭 핸들러 + 빈 paragraph(Shift+Enter 2회) 시각 공간 확보.
            // Tailwind empty: selector가 react-markdown 자식 구조에서 일관 X → inline style fallback.
            const highlighted = highlightMentions(children, onUserMentionClick, onGroupMentionClick, map);
            const arr = Array.isArray(children) ? children : [children];
            const isEmpty = arr.every((c) => c === null || c === undefined ||
              (typeof c === 'string' && c.trim() === ''));
            return <p className="leading-relaxed" style={isEmpty ? { minHeight: '1em' } : undefined}>{highlighted}</p>;
          },
          ul({ children }) {
            return <ul className="ml-4 list-disc">{children}</ul>;
          },
          ol({ children }) {
            return <ol className="ml-4 list-decimal">{children}</ol>;
          },
          blockquote({ children }) {
            return (
              <blockquote className="border-l-2 border-control-strong pl-3 text-muted-foreground">
                {children}
              </blockquote>
            );
          },
          h1({ children }) {
            return <h1 className="mb-1 mt-2 text-2xl font-bold leading-snug">{children}</h1>;
          },
          h2({ children }) {
            return <h2 className="mb-1 mt-2 text-xl font-bold leading-snug">{children}</h2>;
          },
          h3({ children }) {
            return <h3 className="mb-0.5 mt-1.5 text-lg font-semibold leading-snug">{children}</h3>;
          },
          h4({ children }) {
            return <h4 className="mb-0.5 mt-1.5 text-base font-semibold leading-snug">{children}</h4>;
          },
          h5({ children }) {
            return <h5 className="mb-0.5 mt-1 text-sm font-semibold leading-snug text-hover-foreground">{children}</h5>;
          },
          h6({ children }) {
            return <h6 className="mb-0.5 mt-1 text-xs font-semibold uppercase leading-snug tracking-wide text-muted-foreground">{children}</h6>;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    ),
    [content, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, map, router],
  );

  return <div className="prose-sm max-w-none break-words text-sm text-hover-foreground">{rendered}</div>;
});

function GroupChip({ display, onClick }: { display: string; onClick?: (e: React.MouseEvent) => void }) {
  // 라이트=orange-700 / 다크=orange-300 (#257 라이트모드 색상 반영).
  const cls = 'rounded bg-orange-500/20 px-1 font-medium text-orange-700 dark:text-orange-300';
  return onClick ? (
    <button type="button" onClick={onClick} className={`cursor-pointer ${cls} transition-colors hover:bg-orange-500/30 hover:text-orange-800 dark:hover:text-orange-200`}>
      {display}
    </button>
  ) : (
    <span className={cls}>{display}</span>
  );
}

function highlightMentions(
  children: React.ReactNode,
  onUserClick?: (name: string, e: React.MouseEvent) => void,
  onGroupClick?: (token: string, e: React.MouseEvent) => void,
  map: Map<string, CustomEmojiEntry> = new Map(),
): React.ReactNode {
  if (typeof children === 'string') {
    // @@슬러그(그룹) 또는 @사용자(유저) 모두 캡처. 그룹은 더 긴 prefix(@@)부터 match되도록
    // regex 우선순위: @@슬러그 → @사용자.
    const parts = children.split(/(@@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?|@[\S]+)/g);
    if (parts.length === 1) {
      // 멘션 없는 순수 텍스트 — 커스텀 이모지 처리.
      return <span>{renderWithCustomEmoji(children, map)}</span>;
    }
    return parts.map((part, i) => {
      if (part.startsWith('@@')) {
        // 레거시 평문 그룹 mention(@@slug) — 클릭 시 그룹 멤버 popup. slug는 @@ 제거 후.
        // 표시는 단일 `@`로 통일(유저 멘션·신규 칩과 일관).
        const slug = part.slice(2);
        return (
          <GroupChip
            key={i}
            display={`@${slug}`}
            onClick={onGroupClick ? (e) => { e.stopPropagation(); onGroupClick(slug, e); } : undefined}
          />
        );
      }
      if (part.startsWith('@')) {
        // 사용자 mention — 클릭 시 프로필 popup. name은 @ 제거 후.
        // 이메일형(@word.tld) 또는 다른 @ 포함 토큰(foo@host)은 멘션이 아니므로 그냥 텍스트로.
        const name = part.slice(1);
        if (name.includes('.') || name.includes('@')) {
          return <span key={i}>{part}</span>;
        }
        const handler = onUserClick;
        return handler ? (
          <button
            key={i}
            type="button"
            onClick={(e) => { e.stopPropagation(); handler(name, e); }}
            className="cursor-pointer rounded bg-blue-500/20 px-0.5 text-blue-700 dark:text-blue-400 transition-colors hover:bg-blue-500/30 hover:text-blue-800 dark:hover:text-blue-300"
          >
            {part}
          </button>
        ) : (
          <span key={i} className="rounded bg-blue-500/20 px-0.5 text-blue-700 dark:text-blue-400">{part}</span>
        );
      }
      // 멘션이 아닌 텍스트 조각 — 커스텀 이모지 처리.
      return <span key={i}>{renderWithCustomEmoji(part, map)}</span>;
    });
  }
  if (Array.isArray(children)) {
    return children.map((child, i) =>
      typeof child === 'string' ? <span key={i}>{highlightMentions(child, onUserClick, onGroupClick, map)}</span> : child,
    );
  }
  return children;
}
