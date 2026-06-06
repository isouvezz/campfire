'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { BarChartHorizontalBig, Loader2, Paperclip, Send, Smile, X } from 'lucide-react';
import { useEditor, useEditorState, EditorContent, type Editor, ReactNodeViewRenderer } from '@tiptap/react';
import { BubbleMenu } from '@tiptap/react/menus';
import { CodeBlockView } from './CodeBlockView';
import { CreatePollModal } from './CreatePollModal';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Mention from '@tiptap/extension-mention';
import Link from '@tiptap/extension-link';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import { Extension } from '@tiptap/react';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { jsonToMarkdown, buildAcceptAttribute } from '@campfire/shared';
import { useChannelDraft } from '../hooks/useChannelDraft';
import { useMentionData } from '../hooks/useMentionData';
import { filterUsers, filterGroups, filterChannels, highlightParts, type MentionUser, type MentionGroup, type MentionChannel } from '../lib/mention-match';
import { filterEmojis, flattenStandardEmojis, type EmojiCandidate, type StandardEmoji, type CustomEmojiLite } from '../lib/emoji-match';
import { useCustomEmojiCtx } from './CustomEmojiContext';
import { EmojiMartPicker } from './EmojiPicker';
import { getAvatarColor } from '@/lib/avatar-color';
import { getRoleLabel } from '@campfire/shared';
import { collectMentionUserIds, formatFileSize, isLikelyCode, replaceEmojiShortcodes } from './_lib';
import { markdownToTiptap } from '../lib/markdown-to-tiptap';
import { insertCodeBlockFromSelection, selectionTouchesCodeBlock, releaseCodeBlock } from './code-block-commands';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { hapticLight } from '@/lib/mobile-bridge';
import { useToast } from '@/components/ui/Toast';
import { isOverLengthLimit, buildTextAttachmentFile, MAX_MESSAGE_LENGTH } from '../lib/long-message';

const lowlight = createLowlight(common);

// 표준 이모지(@emoji-mart/data ~100KB)는 첫 ':' 트리거 시 1회만 동적 import + 평탄화 후 모듈 캐시.
let standardEmojiCache: StandardEmoji[] | null = null;

/** TipTap 에디터 내용을 마크다운 문자열로 직렬화 */
function editorToMarkdown(editor: Editor): string {
  return jsonToMarkdown(editor.getJSON());
}

// 파일 선택창 accept — 허용 확장자 단일 소스(@campfire/shared)에서 파생(서버 검증과 일치).
const ATTACHMENT_ACCEPT = buildAcceptAttribute();

interface ChatInputProps {
  onSend: (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], mentionedUserIds?: string[]) => Promise<void>;
  onTyping?: () => void;
  onTypingStop?: () => void;
  disabled?: boolean;
  classId?: string | null;
  channelId?: string | null;
  channelName?: string | null;
  channelType?: string;
  /** 작성 전용 모드(자동메시지 등): 액션 버튼(첨부/투표/전송) 숨김, Enter=줄바꿈, getContent()로 내용 읽기. */
  composeMode?: boolean;
  /** composeMode 초기 내용(임베드 마크다운). 편집 로드용. */
  initialContent?: string;
  /** placeholder 오버라이드. */
  placeholder?: string;
}

interface PendingFile {
  file: File;
  uploading: boolean;
  progress?: number; // 0-100
  error?: string;
  result?: { fileName: string; fileSize: number; mimeType: string; url: string };
}

export interface ChatInputHandle {
  insertText: (text: string) => void;
  focus: () => void;
  getContent?: () => { content: string; mentionedUserIds: string[] };
  /** 외부(채팅 영역 전체 드롭존)에서 떨어뜨린 파일을 입력창 첨부 흐름으로 넣는다. */
  addFiles: (files: File[]) => void;
}

export const ChatInput = forwardRef<ChatInputHandle, ChatInputProps>(function ChatInput({ onSend, onTyping, onTypingStop, disabled, classId, channelId, channelName, channelType, composeMode, initialContent, placeholder }, ref) {
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [pendingLong, setPendingLong] = useState<{
    content: string;
    mentionedUserIds: string[];
    existing: NonNullable<PendingFile['result']>[];
  } | null>(null);
  const [isSending, setIsSending] = useState(false);
  // isSending state는 React batch 때문에 같은 microtask 내 중복 호출 시 stale.
  // 동기 ref 가드로 Enter 빠른 중복 발화에서 한 번만 통과 보장.
  const sendingRef = useRef(false);
  // editorProps.handlePaste에서 호출. useEditor는 1회 호출이라 직접 closure로 사용 시 stale.
  const processFilesRef = useRef<(files: File[]) => void>(() => {});
  const [showEmoji, setShowEmoji] = useState(false);
  const [showPoll, setShowPoll] = useState(false);
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkInputValue, setLinkInputValue] = useState('');
  const linkInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const classIdRef = useRef(classId);
  classIdRef.current = classId;
  const composeModeRef = useRef(composeMode);
  composeModeRef.current = composeMode;
  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;
  const onTypingStopRef = useRef(onTypingStop);
  onTypingStopRef.current = onTypingStop;
  const filesRef = useRef(files);
  filesRef.current = files;

  const [charCount, setCharCount] = useState(0);
  // 멘션 팝업 state — 사용자(@) / 그룹(@@) 별도. query만 보관, 선택은 imperative ref로.
  // command는 항상 LATEST 것을 ref로 호출해야 한다 — onUpdate가 다시 fire될 때마다 갱신되며,
  // React state로 capture하면 stale closure로 인해 부분 교체 버그 발생 ("@김강"+Tab → "@김강사 강").
  const [mentionPopup, setMentionPopup] = useState<{ query: string } | null>(null);
  const [groupMentionPopup, setGroupMentionPopup] = useState<{ query: string } | null>(null);
  const [channelMentionPopup, setChannelMentionPopup] = useState<{ query: string } | null>(null);
  // 이모지 콜론(:) 자동완성 — 멘션과 달리 본문에 텍스트(글리프/:name:)를 삽입.
  // 콜론은 일반 텍스트에 흔하므로 선택 상태를 컴포넌트가 직접 보유하고, "후보가 있을 때만"
  // 키 인터셉트한다(후보 0개면 Enter는 전송으로 흘려보냄).
  const [emojiPopup, setEmojiPopup] = useState<{ query: string } | null>(null);
  const [emojiSelectedIndex, setEmojiSelectedIndex] = useState(0);
  const [standardEmojis, setStandardEmojis] = useState<StandardEmoji[]>(() => standardEmojiCache ?? []);
  const emojiCommandRef = useRef<((attrs: { insert: string }) => void) | null>(null);
  const mentionCommandRef = useRef<((attrs: { id: string; label: string }) => void) | null>(null);
  const groupMentionCommandRef = useRef<((attrs: { id: string; label: string }) => void) | null>(null);
  const channelMentionCommandRef = useRef<((attrs: { id: string; label: string }) => void) | null>(null);
  const mentionPopupRef = useRef<MentionPopupHandle | null>(null);
  const groupMentionPopupRef = useRef<GroupMentionPopupHandle | null>(null);
  const channelMentionPopupRef = useRef<ChannelMentionPopupHandle | null>(null);
  // 자기 폼 참조 — Enter 전송 시 정적 id(getElementById)는 스레드/메인 컴포저가 동시에 있을 때
  // 첫 번째(메인) 폼을 submit하는 버그가 있어, 이 인스턴스의 폼을 직접 submit한다.
  const formRef = useRef<HTMLFormElement>(null);

  const editor = useEditor({
    extensions: [
      // Shift+Enter → 리스트 안이면 새 항목 추가, 아니면 새 단락
      Extension.create({
        name: 'shiftEnterNewLine',
        addKeyboardShortcuts() {
          return {
            'Shift-Enter': ({ editor: e }) => {
              // 리스트 안이면 splitListItem으로 같은 레벨 새 항목
              if (e.isActive('listItem')) {
                return e.commands.splitListItem('listItem');
              }
              // 일반 텍스트면 새 단락
              return e.commands.splitBlock();
            },
          };
        },
      }),
      StarterKit.configure({
        hardBreak: false, // Shift+Enter를 splitBlock으로 대체
        codeBlock: false,
        code: { HTMLAttributes: { class: 'rounded bg-control/50 px-1 py-0.5 text-xs text-orange-300 font-mono' } },
        bulletList: { HTMLAttributes: { class: 'ml-4 list-disc' } },
        orderedList: { HTMLAttributes: { class: 'ml-4 list-decimal' } },
        blockquote: { HTMLAttributes: { class: 'border-l-2 border-control-strong pl-3 text-muted-foreground' } },
        bold: { HTMLAttributes: { class: 'font-bold text-foreground-strong' } },
        italic: { HTMLAttributes: { class: 'italic' } },
        strike: { HTMLAttributes: { class: 'line-through text-subtle-foreground' } },
      }),
      CodeBlockLowlight.extend({
        addNodeView() { return ReactNodeViewRenderer(CodeBlockView); },
      }).configure({
        lowlight,
        defaultLanguage: 'plaintext',
        HTMLAttributes: { class: 'rounded bg-code-bg p-2 font-mono text-xs text-hover-foreground my-1 overflow-x-auto max-w-full' },
      }),
      Link.configure({ openOnClick: false, autolink: true }),
      Placeholder.configure({
        placeholder: placeholder
          ? placeholder
          : channelName
          ? channelType === 'DM'
            ? `@${channelName}에게 메시지 보내기`
            : `# ${channelName}에 메시지 보내기`
          : '메시지를 입력하세요...',
        emptyEditorClass: 'is-editor-empty',
      }),
      // 사용자 멘션 — `@` trigger
      Mention.extend({ name: 'mention' }).configure({
        HTMLAttributes: { class: 'rounded bg-blue-500/20 px-0.5 text-blue-400 font-medium' },
        renderHTML({ options, node }) {
          return ['span', options.HTMLAttributes, `@${(node.attrs as Record<string, string>)['label'] ?? ''}`];
        },
        suggestion: {
          char: '@',
          pluginKey: new PluginKey('mention'),
          // @@ 시작이면 그룹 멘션이라 사용자 멘션은 비활성 (allow=false)
          allow: ({ state, range }: { state: { doc: { textBetween: (from: number, to: number) => string } }; range: { from: number } }) => {
            const before = state.doc.textBetween(Math.max(0, range.from - 2), range.from);
            return !before.endsWith('@');
          },
          items: ({ query }: { query: string }) => [query],
          render: () => {
            return {
              onStart: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
                mentionCommandRef.current = props.command;
                setMentionPopup({ query: props.query });
              },
              onUpdate: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
                // command를 매 키스트로크마다 ref 갱신 — TipTap suggestion이 fresh range로 새 command 발급.
                // ref로 항상 LATEST를 호출해야 부분 교체 버그(stale range) 방지.
                mentionCommandRef.current = props.command;
                setMentionPopup({ query: props.query });
              },
              onKeyDown: (props: { event: KeyboardEvent }) => {
                const handle = mentionPopupRef.current;
                const key = props.event.key;
                if (key === 'Escape') {
                  setMentionPopup(null);
                  return true;
                }
                if (key === 'ArrowDown') {
                  handle?.selectNext();
                  return true;
                }
                if (key === 'ArrowUp') {
                  handle?.selectPrev();
                  return true;
                }
                if (key === 'Enter' || key === 'Tab') {
                  const selected = handle?.getSelected();
                  if (selected && mentionCommandRef.current) {
                    mentionCommandRef.current({ id: selected.id, label: selected.name });
                  }
                  setMentionPopup(null);
                  return true;
                }
                return false;
              },
              onExit: () => {
                mentionCommandRef.current = null;
                setMentionPopup(null);
              },
            };
          },
        },
      }),
      // 그룹 멘션 — `@@` trigger. 별 instance + 별 pluginKey + 별 node name으로 충돌 회피.
      // tiptap-extension-mention의 char는 단일 문자 가정이지만 prefix 매칭으로 동작.
      Mention.extend({ name: 'groupMention' }).configure({
        HTMLAttributes: { class: 'rounded bg-orange-500/20 px-1 text-orange-300 font-medium' },
        renderHTML({ options, node }) {
          return ['span', options.HTMLAttributes, `@@${(node.attrs as Record<string, string>)['label'] ?? ''}`];
        },
        suggestion: {
          char: '@@',
          pluginKey: new PluginKey('groupMention'),
          items: ({ query }: { query: string }) => [query],
          render: () => {
            return {
              onStart: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
                groupMentionCommandRef.current = props.command;
                setGroupMentionPopup({ query: props.query });
              },
              onUpdate: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
                groupMentionCommandRef.current = props.command;
                setGroupMentionPopup({ query: props.query });
              },
              onKeyDown: (props: { event: KeyboardEvent }) => {
                const handle = groupMentionPopupRef.current;
                const key = props.event.key;
                if (key === 'Escape') {
                  setGroupMentionPopup(null);
                  return true;
                }
                if (key === 'ArrowDown') {
                  handle?.selectNext();
                  return true;
                }
                if (key === 'ArrowUp') {
                  handle?.selectPrev();
                  return true;
                }
                if (key === 'Enter' || key === 'Tab') {
                  const selected = handle?.getSelected();
                  if (selected && groupMentionCommandRef.current) {
                    groupMentionCommandRef.current({ id: selected.id, label: selected.slug });
                  }
                  setGroupMentionPopup(null);
                  return true;
                }
                return false;
              },
              onExit: () => {
                groupMentionCommandRef.current = null;
                setGroupMentionPopup(null);
              },
            };
          },
        },
      }),
      // 채널 멘션 — `#` trigger. 별 instance + 별 pluginKey + 별 node name.
      // `#채널명` 칩으로 렌더. 공백 입력 시 suggestion 종료 → StarterKit 제목 입력룰(`# `)이 처리.
      Mention.extend({ name: 'channelMention' }).configure({
        HTMLAttributes: { class: 'rounded bg-indigo-500/20 px-0.5 text-indigo-300 font-medium' },
        renderHTML({ options, node }) {
          return ['span', options.HTMLAttributes, `#${(node.attrs as Record<string, string>)['label'] ?? ''}`];
        },
        suggestion: {
          char: '#',
          pluginKey: new PluginKey('channelMention'),
          // 줄 시작이든 중간이든 # 직후 채널 자동완성. 공백 입력 시 suggestion 종료(→ 제목 입력룰이 처리).
          items: ({ query }: { query: string }) => [query],
          render: () => ({
            onStart: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
              channelMentionCommandRef.current = props.command;
              setChannelMentionPopup({ query: props.query });
            },
            onUpdate: (props: { query: string; command: (attrs: { id: string; label: string }) => void }) => {
              channelMentionCommandRef.current = props.command;
              setChannelMentionPopup({ query: props.query });
            },
            onKeyDown: (props: { event: KeyboardEvent }) => {
              const handle = channelMentionPopupRef.current;
              const key = props.event.key;
              if (key === 'Escape') { setChannelMentionPopup(null); return true; }
              if (key === 'ArrowDown') { handle?.selectNext(); return true; }
              if (key === 'ArrowUp') { handle?.selectPrev(); return true; }
              if (key === 'Enter' || key === 'Tab') {
                const selected = handle?.getSelected();
                if (selected && channelMentionCommandRef.current) {
                  channelMentionCommandRef.current({ id: selected.id, label: selected.name });
                }
                setChannelMentionPopup(null);
                return true;
              }
              return false;
            },
            onExit: () => { channelMentionCommandRef.current = null; setChannelMentionPopup(null); },
          }),
        },
      }),
      // 이모지 콜론(:) 자동완성 — Mention(노드/칩)이 아니라 raw Suggestion 플러그인으로
      // 본문에 텍스트(글리프 or :name:)를 삽입한다. 잔여 노드 타입을 만들지 않는다.
      Extension.create({
        name: 'emojiColonSuggestion',
        addProseMirrorPlugins() {
          return [
            Suggestion<string, { insert: string }>({
              editor: this.editor,
              char: ':',
              pluginKey: new PluginKey('emojiColon'),
              allowSpaces: false,
              startOfLine: false,
              // ':' 직전이 영숫자면 차단 → http:// (p:) · 3:30 등 오발동 방지.
              allow: ({ state, range }) => {
                const before = state.doc.textBetween(Math.max(0, range.from - 1), range.from, undefined, '￼');
                return !/[A-Za-z0-9]/.test(before);
              },
              items: ({ query }) => [query], // 실제 필터는 컴포넌트가 수행(프리로드 캐시 접근).
              command: ({ editor: e, range, props }) => {
                // 글리프/:name: 뒤에 공백 1개 — 다음 입력 분리(디스코드 동일).
                e.chain().focus().insertContentAt(range, `${props.insert} `).run();
              },
              render: () => ({
                onStart: (props) => { emojiCommandRef.current = props.command; setEmojiPopup({ query: props.query }); },
                onUpdate: (props) => { emojiCommandRef.current = props.command; setEmojiPopup({ query: props.query }); },
                onKeyDown: ({ event }) => {
                  const cands = emojiCandidatesRef.current;
                  if (cands.length === 0) return false; // 후보 없으면 일반 키 동작(전송 등) 유지
                  const key = event.key;
                  if (key === 'Escape') { setEmojiPopup(null); return true; }
                  if (key === 'ArrowDown') { setEmojiSelectedIndex((i) => Math.min(i + 1, cands.length - 1)); return true; }
                  if (key === 'ArrowUp') { setEmojiSelectedIndex((i) => Math.max(i - 1, 0)); return true; }
                  if (key === 'Enter' || key === 'Tab') {
                    const sel = cands[emojiSelectedIndexRef.current];
                    if (sel) emojiCommandRef.current?.({ insert: sel.insert });
                    setEmojiPopup(null);
                    return true;
                  }
                  return false;
                },
                onExit: () => { emojiCommandRef.current = null; setEmojiPopup(null); },
              }),
            }),
          ];
        },
      }),
    ],
    content: composeMode && initialContent ? markdownToTiptap(initialContent) : undefined,
    editorProps: {
      attributes: {
        class: 'prose-sm max-w-none text-sm text-foreground-strong focus:outline-none min-h-[20px] max-h-[40vh] overflow-y-auto px-1',
        'aria-label': '메시지 입력',
        role: 'textbox',
      },
      // clipboard image paste — ProseMirror가 base64 inline 텍스트로 삽입하지 않도록 차단 +
      // 우리 첨부 흐름으로 우회. file이면 true 반환 → ProseMirror 처리 skip.
      handlePaste: (_view, event) => {
        const items = (event as ClipboardEvent).clipboardData?.items;
        if (!items) return false;
        const pasted: File[] = [];
        for (let i = 0; i < items.length; i++) {
          if (items[i]!.kind === 'file') {
            const file = items[i]!.getAsFile();
            if (file) pasted.push(file);
          }
        }
        if (pasted.length === 0) {
          // 코드 추정 여러 줄 텍스트 → 단일 코드블록(줄바꿈 보존). 그 외는 기본 동작.
          const text = (event as ClipboardEvent).clipboardData?.getData('text/plain') ?? '';
          // 이미 코드블록 안이면 감싸지 않고 기본 동작(코드 라인 그대로 삽입) — 중첩/분할 방지.
          const { state, dispatch } = _view;
          let inCodeBlock = false;
          state.doc.nodesBetween(state.selection.from, state.selection.to, (n) => { if (n.type.name === 'codeBlock') inCodeBlock = true; });
          if (isLikelyCode(text) && !inCodeBlock) {
            const cb = state.schema.nodes['codeBlock'];
            if (cb) {
              dispatch(state.tr.replaceSelectionWith(cb.create(null, text ? state.schema.text(text) : undefined)));
              return true;
            }
          }
          return false;
        }
        processFilesRef.current(pasted);
        return true;
      },
      handleKeyDown: (_view, event) => {
        // 한글 IME 조합 중 무시
        if (event.isComposing) return false;

        // mention/group mention popup이 열려있으면 Enter/Tab/Arrow를 popup에 양보.
        // editorProps.handleKeyDown이 suggestion plugin onKeyDown보다 먼저 실행돼
        // popup 선택 전에 form submit이 트리거되던 문제 fix.
        // mention/group/channel popup 또는 이모지 후보가 있으면 Enter/Tab/Arrow를 suggestion onKeyDown에 양보.
        // 이모지는 "후보가 있을 때만"(emojiHasItemsRef) — 콜론이 일반 텍스트일 땐 전송을 막지 않는다.
        if (mentionPopupRef.current || groupMentionPopupRef.current || channelMentionPopupRef.current || emojiHasItemsRef.current) {
          return false;
        }

        // Enter → 전송 (Shift+Enter는 커스텀 Extension에서 처리)
        if (!composeModeRef.current && event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          formRef.current?.requestSubmit();
          return true;
        }

        // ↑ 빈 입력창에서 → 마지막 내 메시지 수정 (디스코드 동작)
        if (event.key === 'ArrowUp' && _view.state.doc.textContent.length === 0) {
          window.dispatchEvent(new CustomEvent('edit-last-message'));
          return true;
        }

        return false;
      },
    },
    onUpdate: ({ editor: e, transaction }) => {
      // 채널 전환/포커스 등으로 발생하는 빈 트랜잭션(docChanged=false)에는 타이핑 신호를 보내지 않는다.
      // 이걸 안 거르면 "채널 입장만 해도 상대에게 입력 중으로 보이는" 버그가 생긴다.
      if (transaction.docChanged) onTyping?.();
      // 서버는 마크다운 직렬화 문자열 길이로 검증하므로 같은 기준으로 측정.
      setCharCount(editorToMarkdown(e).length);
    },
    onBlur: () => {
      onTypingStopRef.current?.();
    },
    editable: !disabled,
    immediatelyRender: false,
  }, [channelId, channelName, channelType]);
  // deps에 channelId/channelName/channelType — 채널↔DM 전환 또는 channelName이 뒤늦게
  // 도착할 때 editor를 재생성해 placeholder를 최신화. 없으면 이전 값이 stale하게 남는다.

  // 버블 메뉴 서식 활성 상태 — 선택 변경에 반응형. (BubbleMenu children은 selection 변경만으로
  // 리렌더되지 않으므로 useEditorState로 구독해야 active 표시·코드블록 분기가 최신화된다.)
  const bubbleState = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      touchesCodeBlock: e ? selectionTouchesCodeBlock(e) : false,
      isBold: e?.isActive('bold') ?? false,
      isItalic: e?.isActive('italic') ?? false,
      isStrike: e?.isActive('strike') ?? false,
      isCode: e?.isActive('code') ?? false,
      isLink: e?.isActive('link') ?? false,
    }),
  });
  // editor가 null이면 useEditorState도 null — BubbleMenu는 editor 있을 때만 렌더되나 TS 좁히기용 폴백.
  const bs = bubbleState ?? { touchesCodeBlock: false, isBold: false, isItalic: false, isStrike: false, isCode: false, isLink: false };

  // 버블 기준 위치를 선택 head(드래그 끝점) 캐럿 좌표에 고정한다.
  // 기본값은 선택 영역 '전체' 박스라서, 긴 코드블록을 아래로 드래그하면 시작점이 컴포저 스크롤 위로
  // 사라지며 버블이 화면 최상단까지 끌려 올라간다. head는 항상 보이는 드래그 지점이라 이를 막는다.
  // getBoundingClientRect를 매 측정마다 새로 계산해 스크롤·선택 변경에도 추적된다.
  const bubbleReference = useCallback(() => {
    if (!editor) return null;
    return {
      getBoundingClientRect: () => {
        const c = editor.view.coordsAtPos(editor.state.selection.head);
        return new DOMRect(c.left, c.top, 0, c.bottom - c.top);
      },
    };
  }, [editor]);

  // 채널별 입력 중 임시 저장 — 채널 이동/새로고침 시 텍스트 보존.
  // 전송 성공 시 clearDraft()로 정리.
  const { clearDraft } = useChannelDraft(channelId ?? null, editor);

  const { toast } = useToast();
  // 멘션 후보 프리로드(클래스 진입 시 1회) — 팝업은 이 목록을 클라에서 즉시 필터(서버 왕복 제거).
  const { members: mentionMembers, groups: mentionGroups, channels: mentionChannels } = useMentionData(classId ?? null);

  // 커스텀 이모지(클래스별) — EmojiPicker와 동일 컨텍스트. :name: 토큰으로 삽입/렌더된다.
  const { items: customEmojiItems } = useCustomEmojiCtx();
  const customEmojis = useMemo<CustomEmojiLite[]>(
    () => customEmojiItems.map((e) => ({ name: e.name, imageUrl: e.imageUrl })),
    [customEmojiItems],
  );
  // 현재 쿼리에 대한 후보 — 팝업 렌더 + 키보드 핸들링 공용.
  const emojiCandidates = useMemo<EmojiCandidate[]>(
    () => (emojiPopup ? filterEmojis(emojiPopup.query, standardEmojis, customEmojis) : []),
    [emojiPopup, standardEmojis, customEmojis],
  );
  // editorProps.handleKeyDown / Suggestion.onKeyDown은 useEditor 초기화 클로저(=stale)라 ref로 최신값 접근.
  const emojiCandidatesRef = useRef(emojiCandidates);
  emojiCandidatesRef.current = emojiCandidates;
  const emojiSelectedIndexRef = useRef(emojiSelectedIndex);
  emojiSelectedIndexRef.current = emojiSelectedIndex;
  const emojiHasItemsRef = useRef(false);
  emojiHasItemsRef.current = emojiCandidates.length > 0;

  // 쿼리 변경 시 선택 인덱스 초기화.
  useEffect(() => { setEmojiSelectedIndex(0); }, [emojiPopup?.query]);

  // 첫 ':' 트리거 시 표준 이모지 데이터 1회 로드(번들 초기 영향 0). 실패 시 커스텀만 동작.
  useEffect(() => {
    if (!emojiPopup || standardEmojiCache) return;
    let cancelled = false;
    void import('@emoji-mart/data').then((m) => {
      standardEmojiCache = flattenStandardEmojis(m.default as unknown as import('@emoji-mart/data').EmojiMartData);
      if (!cancelled) setStandardEmojis(standardEmojiCache);
    }).catch(() => { /* 데이터 로드 실패: 커스텀 이모지만 노출 */ });
    return () => { cancelled = true; };
  }, [emojiPopup]);

  // disabled 변경 시 editable 업데이트
  useEffect(() => {
    if (editor) editor.setEditable(!disabled);
  }, [editor, disabled]);

  // 채널 변경 시 포커스 — 단, 터치 기기(모바일)에선 자동 포커스가 소프트 키보드를 띄워
  // 채널 입장마다 거슬리므로 제외. 데스크톱/마우스 환경에서만 자동 포커스(입력창 탭 시엔 정상 동작).
  useEffect(() => {
    if (!editor || disabled) return;
    const isTouch = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(pointer: coarse)').matches;
    if (isTouch) return;
    requestAnimationFrame(() => editor.commands.focus());
  }, [editor, disabled, classId]);

  // 언마운트 시 typing-stop 발신 (ghost 인디케이터 방지)
  useEffect(() => {
    return () => {
      onTypingStopRef.current?.();
    };
  }, []);

  useImperativeHandle(ref, () => ({
    insertText: (text: string) => {
      if (editor) {
        editor.chain().focus().insertContent(text).run();
      }
    },
    focus: () => {
      editor?.commands.focus();
    },
    getContent: () => {
      const json = editor?.getJSON() ?? { type: 'doc', content: [] };
      return { content: jsonToMarkdown(json).trim(), mentionedUserIds: collectMentionUserIds(json) };
    },
    addFiles: (files: File[]) => {
      // 채팅 영역 전체 드롭존(ChatPanel)에서 호출 — 입력창 첨부 흐름 재사용.
      processFilesRef.current?.(files);
      editor?.commands.focus();
    },
  }));

  // 파일 업로드 (XHR로 진행률 추적)
  function uploadFile(file: File, onProgress: (pct: number) => void): Promise<PendingFile['result']> {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      formData.append('file', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/v1/upload');

      // 진행률 변화가 1% 미만이면 스킵해 setState 폭증 방지
      let lastReported = -1;
      xhr.upload.addEventListener('progress', (e) => {
        if (!e.lengthComputable) return;
        const pct = Math.round((e.loaded / e.total) * 100);
        if (pct === lastReported) return;
        lastReported = pct;
        onProgress(pct);
      });

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const json = JSON.parse(xhr.responseText) as { data: PendingFile['result'] };
            resolve(json.data);
          } catch {
            reject(new Error('업로드 응답 파싱 실패'));
          }
        } else {
          let msg = '업로드에 실패했습니다';
          try {
            const err = JSON.parse(xhr.responseText) as { error?: { message?: string } };
            if (err.error?.message) msg = err.error.message;
          } catch { /* keep default */ }
          reject(new Error(msg));
        }
      };

      xhr.onerror = () => reject(new Error('네트워크 오류'));
      xhr.send(formData);
    });
  }

  // useEffect 없이 매 render마다 ref sync — processFiles는 closure로 setFiles 등 참조하니 stable identity 아님.
  processFilesRef.current = processFiles;

  function processFiles(fileList: File[]) {
    if (fileList.length === 0) return;
    // paste + drag&drop 동시 발생 시 같은 파일이 중복 업로드되어 OCI bucket 낭비 + 첨부 2회 포함
    // 회귀 방지. (name + size + lastModified) 키로 기존 pending 파일과 dedupe.
    const existingKeys = new Set(filesRef.current.map((f) => `${f.file.name} ${f.file.size} ${f.file.lastModified}`));
    const unique = fileList.filter((f) => {
      const key = `${f.name} ${f.size} ${f.lastModified}`;
      if (existingKeys.has(key)) return false;
      existingKeys.add(key);
      return true;
    });
    if (unique.length === 0) return;
    const newFiles: PendingFile[] = unique.map((f) => ({ file: f, uploading: true, progress: 0 }));
    setFiles((prev) => [...prev, ...newFiles]);

    newFiles.forEach(async (pf) => {
      try {
        const result = await uploadFile(pf.file, (pct) => {
          setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, progress: pct } : f));
        });
        setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, uploading: false, progress: 100, result: result ?? undefined } : f));
      } catch (e) {
        setFiles((prev) => prev.map((f) => f.file === pf.file ? { ...f, uploading: false, error: (e instanceof Error ? e.message : '업로드 실패') } : f));
      }
    });
  }

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (!selected) return;
    processFiles(Array.from(selected));
    if (fileInputRef.current) fileInputRef.current.value = '';
    editor?.commands.focus();
  }

  // 드래그앤드롭 — 드롭존은 채팅 영역 전체(ChatPanel)가 소유한다. 떨어진 파일은
  // ChatInputHandle.addFiles로 들어와 processFiles로 흐른다. (입력창 단독 드롭존은 메시지 목록
  // 위 드롭 시 브라우저가 파일을 열어버리는 문제가 있어 ChatPanel로 이관)
  // (paste는 editorProps.handlePaste에서 처리 — ProseMirror가 image inline 삽입하기 전 차단)

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    editor?.commands.focus();
  }

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if (composeMode) return;
    if (!editor) return;
    if (sendingRef.current) return;  // 동기 가드 (Enter 중복 발화 차단)

    let content = editorToMarkdown(editor).trim();
    content = replaceEmojiShortcodes(content, new Set(customEmojis.map((e) => e.name)));

    // 멘션 노드의 userId 수집 — 본문엔 @이름만 직렬화되므로 권위 있는 멘션 신호는 id로 전달.
    const mentionedUserIds = collectMentionUserIds(editor.getJSON());

    const uploadedFiles = filesRef.current.filter((f) => f.result).map((f) => f.result!);
    const hasUploading = filesRef.current.some((f) => !f.result && !f.error);
    if ((!content && uploadedFiles.length === 0) || hasUploading) return;

    if (isOverLengthLimit(content)) {
      setPendingLong({ content, mentionedUserIds, existing: uploadedFiles });
      return;
    }

    sendingRef.current = true;
    setIsSending(true);

    try {
      await onSendRef.current(content || '📎', uploadedFiles.length > 0 ? uploadedFiles : undefined, mentionedUserIds.length > 0 ? mentionedUserIds : undefined);
      hapticLight(); // 전송 성공 촉각 피드백(네이티브 모바일 한정, 웹 no-op)
      // 전송 성공 후에만 초기화 — 실패 시 사용자가 내용을 재확인·재전송할 수 있도록 보존.
      clearDraft();
      onTypingStopRef.current?.(); // 전송 완료 = 타이핑 종료 → 상대 인디케이터 즉시 해제
      setFiles([]);
      filesRef.current = [];
    } finally {
      sendingRef.current = false;
      setIsSending(false);
      requestAnimationFrame(() => editor.commands.focus());
    }
  }, [editor, clearDraft, customEmojis, composeMode]);

  const confirmLongMessage = useCallback(async () => {
    if (!pendingLong) return;
    const { content, mentionedUserIds, existing } = pendingLong;
    setPendingLong(null);
    sendingRef.current = true;
    setIsSending(true);
    try {
      const uploaded = await uploadFile(buildTextAttachmentFile(content), () => {});
      if (!uploaded) throw new Error('upload failed');
      // 캡션 없이 .txt 첨부만 — 일반 파일 첨부와 동일하게 본문은 무캡션 sentinel('📎').
      // (이전엔 '[긴 메시지 — 첨부 참조]' 문구를 본문에 박아 지저분했음.)
      await onSendRef.current(
        '📎',
        [...existing, uploaded],
        mentionedUserIds.length > 0 ? mentionedUserIds : undefined,
      );
      clearDraft();
      onTypingStopRef.current?.();
      setFiles([]);
      filesRef.current = [];
    } catch {
      // 업로드/전송 실패 — 입력과 첨부를 보존해 사용자가 재시도할 수 있게 둔다.
      toast('메시지 전송에 실패했습니다. 다시 시도해주세요.', 'error');
    } finally {
      sendingRef.current = false;
      setIsSending(false);
      requestAnimationFrame(() => editor?.commands.focus());
    }
  }, [pendingLong, clearDraft, editor, uploadFile, toast]);

  // 아직 결과도 오류도 없는 파일 = 실제로 업로드 중인 파일 (handleSubmit의 가드와 동일 기준)
  const hasUploading = files.some((f) => !f.result && !f.error);
  const uploadedFileCount = files.filter((f) => f.result).length;
  const isEmpty = !editor?.getText().trim();

  return (
    <form
      ref={formRef}
      id="chat-input-form"
      onSubmit={handleSubmit}
      className="relative bg-canvas px-2 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:px-4"
    >
      {/* 멘션 팝업 — 사용자. 프리로드된 멤버를 클라에서 즉시 필터(서버 왕복 X). */}
      {mentionPopup && (
        <MentionPopupWrapper
          ref={mentionPopupRef}
          query={mentionPopup.query}
          members={mentionMembers}
          onSelect={(user) => {
            mentionCommandRef.current?.({ id: user.id, label: user.name });
            setMentionPopup(null);
          }}
        />
      )}

      {/* 멘션 팝업 — 그룹 (@@) */}
      {groupMentionPopup && (
        <GroupMentionPopupWrapper
          ref={groupMentionPopupRef}
          query={groupMentionPopup.query}
          groups={mentionGroups}
          onSelect={(group) => {
            groupMentionCommandRef.current?.({ id: group.id, label: group.slug });
            setGroupMentionPopup(null);
          }}
        />
      )}

      {/* 멘션 팝업 — 채널 (#) */}
      {channelMentionPopup && (
        <ChannelMentionPopupWrapper
          ref={channelMentionPopupRef}
          query={channelMentionPopup.query}
          channels={mentionChannels}
          onSelect={(ch) => {
            channelMentionCommandRef.current?.({ id: ch.id, label: ch.name });
            setChannelMentionPopup(null);
          }}
        />
      )}

      {/* 이모지 콜론(:) 후보 */}
      {emojiPopup && emojiCandidates.length > 0 && (
        <EmojiPopupList
          items={emojiCandidates}
          selectedIndex={emojiSelectedIndex}
          onHover={setEmojiSelectedIndex}
          onSelect={(item) => { emojiCommandRef.current?.({ insert: item.insert }); setEmojiPopup(null); }}
        />
      )}

      {/* 파일 미리보기 */}
      {files.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 max-h-[60px] sm:max-h-[100px] overflow-y-auto">
          {files.map((pf, i) => (
            <div key={pf.file.name + pf.file.size} className="relative flex items-center gap-1.5 overflow-hidden rounded-lg bg-hover px-2.5 py-1.5 text-xs">
              {pf.uploading && pf.progress !== undefined && (
                <div
                  className="absolute inset-y-0 left-0 bg-orange-500/15 transition-all"
                  style={{ width: `${pf.progress}%` }}
                  aria-hidden="true"
                />
              )}
              <span className={`relative truncate max-w-[150px] ${pf.error ? 'text-red-400' : 'text-hover-foreground'}`}>{pf.file.name}</span>
              <span className="relative text-faint-foreground">{formatFileSize(pf.file.size)}</span>
              {pf.uploading && (
                <span className="relative tabular-nums text-muted-foreground">{pf.progress ?? 0}%</span>
              )}
              {pf.error && <span className="relative text-red-400 text-[10px] leading-tight max-w-[120px] truncate">{pf.error}</span>}
              <button type="button" onClick={() => removeFile(i)} className="text-subtle-foreground hover:text-foreground-strong"><X size={12} /></button>
            </div>
          ))}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-input-bg shadow-md dark:border-white/10 dark:shadow-lg md:rounded-lg">
        {editor && (
          <BubbleMenu editor={editor} updateDelay={0} getReferencedVirtualElement={bubbleReference} options={{ placement: 'top-start' }} className="flex items-center gap-0.5 rounded-lg border border-control bg-popover px-1 py-0.5 shadow-xl">
            {bs.touchesCodeBlock ? (
              // 코드블록에 걸친 선택: 인라인 서식 불가 → 코드블록 해제(줄 단위 단락 환원)만 노출(활성 표시).
              <button type="button" title="코드블록 해제" onMouseDown={(e) => { e.preventDefault(); releaseCodeBlock(editor); }}
                className="rounded px-1.5 py-0.5 text-xs bg-control-strong text-foreground-strong">{'{ }'}</button>
            ) : (
              <>
                {([
                  ['isBold', '굵게', () => editor.chain().focus().toggleBold().run(), 'B'],
                  ['isItalic', '기울임', () => editor.chain().focus().toggleItalic().run(), 'I'],
                  ['isStrike', '취소선', () => editor.chain().focus().toggleStrike().run(), 'S'],
                ] as const).map(([key, title, cmd, label]) => (
                  <button key={key} type="button" onMouseDown={(e) => { e.preventDefault(); cmd(); }} title={title}
                    className={`rounded px-1.5 py-0.5 text-xs ${bs[key] ? 'bg-control-strong text-foreground-strong' : 'text-hover-foreground hover:bg-control hover:text-foreground-strong'}`}>
                    {label}
                  </button>
                ))}
                <button type="button" title="코드" onMouseDown={(e) => {
                  e.preventDefault();
                  if (selectionTouchesCodeBlock(editor)) { releaseCodeBlock(editor); return; }
                  const { from, to } = editor.state.selection;
                  const multiline = editor.state.doc.textBetween(from, to, '\n').includes('\n');
                  if (multiline) insertCodeBlockFromSelection(editor);
                  else editor.chain().focus().toggleCode().run();
                }} className={`rounded px-1.5 py-0.5 text-xs ${bs.isCode ? 'bg-control-strong text-foreground-strong' : 'text-hover-foreground hover:bg-control hover:text-foreground-strong'}`}>{'<>'}</button>
                <span className="relative">
                  <button type="button" onMouseDown={(e) => {
                    e.preventDefault();
                    setLinkInputValue(editor.getAttributes('link')['href'] ?? '');
                    setShowLinkPopover((v) => !v);
                    setTimeout(() => linkInputRef.current?.focus(), 0);
                  }} title="링크"
                    className={`rounded px-1.5 py-0.5 text-xs ${bs.isLink ? 'bg-control-strong text-foreground-strong' : 'text-hover-foreground hover:bg-control hover:text-foreground-strong'}`}>🔗</button>
                  {showLinkPopover && (
                    <span className="absolute left-0 top-full mt-1 flex items-center gap-1 rounded border border-control-strong bg-popover p-1 shadow-xl z-50" style={{ minWidth: '200px' }}>
                      <input
                        ref={linkInputRef}
                        type="url"
                        value={linkInputValue}
                        onChange={(e) => setLinkInputValue(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (linkInputValue) editor.chain().focus().setLink({ href: linkInputValue }).run();
                            else editor.chain().focus().unsetLink().run();
                            setShowLinkPopover(false);
                          } else if (e.key === 'Escape') {
                            setShowLinkPopover(false);
                            editor.commands.focus();
                          }
                        }}
                        placeholder="https://..."
                        className="flex-1 min-w-0 rounded bg-control px-1.5 py-0.5 text-xs text-foreground-strong placeholder-subtle-foreground outline-none"
                      />
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          if (linkInputValue) editor.chain().focus().setLink({ href: linkInputValue }).run();
                          else editor.chain().focus().unsetLink().run();
                          setShowLinkPopover(false);
                        }}
                        className="rounded bg-orange-600 px-1.5 py-0.5 text-xs text-white hover:bg-orange-500"
                      >확인</button>
                    </span>
                  )}
                </span>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); if (selectionTouchesCodeBlock(editor)) releaseCodeBlock(editor); else insertCodeBlockFromSelection(editor); }} title="코드블록"
                  className="rounded px-1.5 py-0.5 text-xs text-hover-foreground hover:bg-control hover:text-foreground-strong">{'{ }'}</button>
              </>
            )}
          </BubbleMenu>
        )}
        <div className="flex flex-wrap items-center gap-x-1 gap-y-1.5 px-3 py-2.5 md:flex-nowrap md:items-end md:gap-1.5 md:px-3 md:py-1.5">
          {!composeMode && (
            <>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={disabled}
                className="order-2 rounded-md p-2 md:order-1 md:p-1 text-muted-foreground hover:text-foreground-bright disabled:opacity-30 shrink-0 transition-colors"
                title="파일 첨부"
                aria-label="파일 첨부"
              >
                <Paperclip size={18} />
              </button>
              <input ref={fileInputRef} type="file" multiple accept={ATTACHMENT_ACCEPT} onChange={handleFileSelect} className="hidden" />
            </>
          )}

          {/* TipTap 에디터 — self-center: 한 줄일 때 버튼 행 높이 안에서 세로 중앙 정렬.
              멀티라인이면 에디터가 가장 커져 self-center 무효 → 버튼은 items-end로 하단 정렬 유지. */}
          <div className="order-1 flex w-full min-h-[1.75rem] min-w-0 flex-col justify-center px-1 self-center md:order-2 md:block md:min-h-0 md:w-auto md:flex-1 md:px-0">
            <EditorContent editor={editor} />
          </div>

          {/* 이모지 피커 — flex로 래퍼 높이를 버튼과 일치(인라인 여백 제거, items-end 정렬 어긋남 방지) */}
          <div className="relative flex shrink-0 order-3">
            <button
              type="button"
              onClick={() => setShowEmoji((v) => !v)}
              disabled={disabled}
              className="rounded-md p-2 md:p-1 text-muted-foreground hover:text-foreground-bright disabled:opacity-30 transition-colors"
              title="이모지"
              aria-label="이모지"
            >
              <Smile size={18} />
            </button>
            {showEmoji && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowEmoji(false)} />
                {/* 모바일: 화면 하단 중앙 시트, 데스크탑: 버튼 위 우측 absolute */}
                <div className="fixed left-1/2 -translate-x-1/2 bottom-[calc(env(safe-area-inset-bottom)+4rem)] z-50 sm:absolute sm:left-auto sm:translate-x-0 sm:bottom-10 sm:right-0">
                  {/* 메시지 반응 picker와 동일한 본체(EmojiMartPicker) 사용 — 외형 일치. */}
                  <EmojiMartPicker
                    onSelect={(value) => {
                      editor?.chain().focus().insertContent(value).run();
                      setShowEmoji(false);
                    }}
                  />
                </div>
              </>
            )}
          </div>

          {!composeMode && (
            <button
              type="button"
              onClick={() => setShowPoll(true)}
              disabled={disabled}
              className="order-3 rounded-md p-2 md:p-1 text-muted-foreground hover:text-foreground-bright disabled:opacity-30 shrink-0 transition-colors"
              title="투표 만들기"
              aria-label="투표 만들기"
            >
              <BarChartHorizontalBig size={18} />
            </button>
          )}

          {!composeMode && (
          <button
            type="submit"
            // 탭 시 contenteditable의 포커스를 빼앗지 않게 mousedown 기본동작 차단(클릭=제출은 정상).
            // 안 막으면 Android에서 전송 버튼 탭→에디터 blur로 키보드가 닫혔다가 전송 후 재포커스로
            // 다시 열려 키보드가 깜빡인다. 툴바 버튼들과 동일 패턴.
            onMouseDown={(e) => e.preventDefault()}
            disabled={(isEmpty && uploadedFileCount === 0) || disabled || isSending || hasUploading}
            className={`order-3 ml-auto md:ml-0 shrink-0 rounded-full p-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40 md:rounded-md md:p-1 md:bg-transparent ${(!isEmpty || uploadedFileCount > 0) ? 'bg-orange-500 text-white hover:bg-orange-400 md:text-orange-400 md:hover:bg-transparent md:hover:text-orange-300' : 'text-muted-foreground hover:text-hover-foreground'}`}
            aria-label="전송"
          >
            {isSending ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
          </button>
          )}
        </div>
      </div>

      {/* 글자 수 경고만 표시 (단축키 힌트 제거 — 컴팩트화) */}
      {/* 서버 하드캡 2000자 (messages route). 초과 시 .txt 첨부로 전환 — lib/long-message.ts */}
      {charCount > 1700 && (
        <div className="mt-1 px-1 text-right text-[10px]">
          <span className={charCount > MAX_MESSAGE_LENGTH ? 'text-red-400 font-medium' : 'text-subtle-foreground'}>
            {charCount}/{MAX_MESSAGE_LENGTH}
          </span>
        </div>
      )}
      {channelId && <CreatePollModal open={showPoll} channelId={channelId} onClose={() => setShowPoll(false)} />}
      {pendingLong && (
        <ConfirmDialog
          message="메시지가 너무 깁니다. 첨부파일로 보낼까요?"
          confirmLabel="첨부로 보내기"
          cancelLabel="취소"
          onConfirm={confirmLongMessage}
          onCancel={() => setPendingLong(null)}
        />
      )}
    </form>
  );
});

/**
 * 멘션 팝업 핸들 — TipTap suggestion onKeyDown에서 imperative하게 호출.
 * 키보드 핸들링을 single source of truth(TipTap suggestion plugin)로 두기 위함.
 * popup 내부 document.addEventListener는 제거 — 이중 처리 충돌과 stale closure 방지.
 */
type MentionPopupHandle = {
  selectNext(): void;
  selectPrev(): void;
  getSelected(): { id: string; name: string } | null;
};

type GroupMentionPopupHandle = {
  selectNext(): void;
  selectPrev(): void;
  getSelected(): { id: string; slug: string } | null;
};

type ChannelMentionPopupHandle = {
  selectNext(): void;
  selectPrev(): void;
  getSelected(): { id: string; name: string } | null;
};

// 멘션 이름 강조 — 매칭 부분만 주황 볼드. (mention-match.highlightParts)
function HighlightedName({ name, query }: { name: string; query: string }) {
  return (
    <>
      {highlightParts(name, query).map((p, idx) => (
        <span key={idx} className={p.match ? 'font-semibold text-orange-300' : ''}>{p.text}</span>
      ))}
    </>
  );
}

// 키보드 위/아래 선택 시 선택된 행(data-idx)을 스크롤 컨테이너 안으로 따라오게 한다.
// (이전엔 8개만 렌더 + 스크롤 미동작이라 아래키로 화면 밖 항목 선택이 안 보였음.)
function useScrollSelectedIntoView(selectedIndex: number) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>(`[data-idx="${selectedIndex}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);
  return ref;
}

const GroupMentionPopupWrapper = forwardRef<GroupMentionPopupHandle, {
  query: string;
  groups: MentionGroup[];
  onSelect: (group: { id: string; slug: string }) => void;
}>(function GroupMentionPopupWrapper({ query, groups, onSelect }, ref) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  // 프리로드된 그룹을 클라에서 즉시 필터(서버 왕복 없음).
  const filtered = useMemo(() => filterGroups(groups, query), [groups, query]);
  useEffect(() => { setSelectedIndex(0); }, [query, groups]);

  useImperativeHandle(ref, () => ({
    selectNext: () => setSelectedIndex((i) => (filtered.length === 0 ? 0 : Math.min(i + 1, filtered.length - 1))),
    selectPrev: () => setSelectedIndex((i) => Math.max(i - 1, 0)),
    getSelected: () => filtered[selectedIndex] ?? null,
  }), [filtered, selectedIndex]);
  const listRef = useScrollSelectedIntoView(selectedIndex);

  if (filtered.length === 0) return null;

  return (
    <div ref={listRef} className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-control bg-hover py-1 shadow-xl z-50">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-subtle-foreground">그룹 멘션</div>
      {filtered.map((group, i) => (
        <button
          key={group.id}
          type="button"
          data-idx={i}
          onMouseEnter={() => setSelectedIndex(i)}
          onClick={() => onSelect(group)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-control text-foreground-strong' : 'text-hover-foreground hover:bg-control/50'
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-orange-700/40 text-[11px] font-bold text-orange-300">@@</div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm"><HighlightedName name={group.name} query={query} /></div>
            <div className="truncate font-mono text-[10px] text-orange-400">@@{group.slug} · 멤버 {group.memberCount}명</div>
          </div>
        </button>
      ))}
    </div>
  );
});

const ChannelMentionPopupWrapper = forwardRef<ChannelMentionPopupHandle, {
  query: string;
  channels: MentionChannel[];
  onSelect: (channel: { id: string; name: string }) => void;
}>(function ChannelMentionPopupWrapper({ query, channels, onSelect }, ref) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const filtered = useMemo(() => filterChannels(channels, query), [channels, query]);
  useEffect(() => { setSelectedIndex(0); }, [query, channels]);
  useImperativeHandle(ref, () => ({
    selectNext: () => setSelectedIndex((i) => (filtered.length === 0 ? 0 : Math.min(i + 1, filtered.length - 1))),
    selectPrev: () => setSelectedIndex((i) => Math.max(i - 1, 0)),
    getSelected: () => filtered[selectedIndex] ?? null,
  }), [filtered, selectedIndex]);
  const listRef = useScrollSelectedIntoView(selectedIndex);
  if (filtered.length === 0) return null;
  return (
    <div ref={listRef} className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-control bg-hover py-1 shadow-xl z-50">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-subtle-foreground">채널</div>
      {filtered.map((ch, i) => (
        <button
          key={ch.id}
          type="button"
          data-idx={i}
          onMouseEnter={() => setSelectedIndex(i)}
          onClick={() => onSelect(ch)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-control text-foreground-strong' : 'text-hover-foreground hover:bg-control/50'
          }`}
        >
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-700/40 text-[13px] font-bold text-indigo-300">#</div>
          <div className="min-w-0 flex-1 truncate text-sm"><HighlightedName name={ch.name} query={query} /></div>
        </button>
      ))}
    </div>
  );
});

// 이모지 콜론(:) 후보 리스트. 멘션 팝업과 달리 선택 상태는 부모(ChatInput)가 들고,
// 여기선 표시 + hover/click만 담당한다(forwardRef handle 불필요).
function EmojiPopupList({
  items, selectedIndex, onHover, onSelect,
}: {
  items: EmojiCandidate[];
  selectedIndex: number;
  onHover: (index: number) => void;
  onSelect: (item: EmojiCandidate) => void;
}) {
  const listRef = useScrollSelectedIntoView(selectedIndex);
  if (items.length === 0) return null;
  return (
    <div ref={listRef} className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-control bg-hover py-1 shadow-xl z-50">
      <div className="px-3 py-1 text-[10px] uppercase tracking-wide text-subtle-foreground">이모지</div>
      {items.map((item, i) => (
        <button
          key={item.key}
          type="button"
          data-idx={i}
          onMouseEnter={() => onHover(i)}
          onClick={() => onSelect(item)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-control text-foreground-strong' : 'text-hover-foreground hover:bg-control/50'
          }`}
        >
          {item.type === 'custom' ? (
            <img src={item.imageUrl} alt="" className="h-6 w-6 shrink-0 object-contain" draggable={false} />
          ) : (
            <span className="w-6 shrink-0 text-center text-lg leading-none">{item.native}</span>
          )}
          <span className="min-w-0 flex-1 truncate">:{item.label}:</span>
          {item.type === 'custom' && (
            <span className="shrink-0 rounded bg-indigo-500/20 px-1 text-[9px] text-indigo-300">커스텀</span>
          )}
        </button>
      ))}
    </div>
  );
}

type MentionItem = MentionUser & { isAll?: boolean };

const MentionPopupWrapper = forwardRef<MentionPopupHandle, {
  query: string;
  members: MentionUser[];
  onSelect: (user: { id: string; name: string }) => void;
}>(function MentionPopupWrapper({ query, members, onSelect }, ref) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  // 프리로드된 멤버를 클라에서 즉시 필터/랭킹(부분일치·초성·prefix). 서버 왕복 없음.
  const filtered = useMemo(() => filterUsers(members, query), [members, query]);
  // @all 가상 항목 — 'all'의 prefix일 때 상단 노출.
  const showAll = 'all'.startsWith(query.trim().toLowerCase());
  const items = useMemo<MentionItem[]>(
    () => (showAll ? [{ id: 'all', name: 'all', role: '채널 전원', isAll: true }, ...filtered] : filtered),
    [showAll, filtered],
  );
  useEffect(() => { setSelectedIndex(0); }, [query, members]);

  useImperativeHandle(ref, () => ({
    selectNext: () => setSelectedIndex((i) => (items.length === 0 ? 0 : Math.min(i + 1, items.length - 1))),
    selectPrev: () => setSelectedIndex((i) => Math.max(i - 1, 0)),
    getSelected: () => items[selectedIndex] ?? null,
  }), [items, selectedIndex]);
  const listRef = useScrollSelectedIntoView(selectedIndex);

  if (items.length === 0) return null;

  return (
    <div ref={listRef} className="absolute bottom-full left-0 right-0 mb-1 w-auto sm:w-72 sm:right-auto max-h-64 overflow-y-auto rounded-lg border border-control bg-hover py-1 shadow-xl z-50">
      {items.map((item, i) => (
        <button
          key={item.id}
          type="button"
          data-idx={i}
          onMouseEnter={() => setSelectedIndex(i)}
          onClick={() => onSelect(item)}
          className={`flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-sm ${
            i === selectedIndex ? 'bg-control text-foreground-strong' : 'text-hover-foreground hover:bg-control/50'
          }`}
        >
          {item.isAll ? (
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs font-bold text-white">@</div>
          ) : item.avatarUrl ? (
            <img src={item.avatarUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
          ) : (
            <div className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold text-foreground-strong ${getAvatarColor(item.id)}`}>
              {item.name.charAt(0)}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 truncate text-sm">
              <span className="truncate">
                {item.isAll ? '@all' : <HighlightedName name={item.name} query={query} />}
              </span>
              {item.emailPrefix && (
                <span className="truncate font-mono text-[10px] text-subtle-foreground" title={`${item.emailPrefix}@…`}>{item.emailPrefix}</span>
              )}
            </div>
            <div className="truncate text-[10px] text-subtle-foreground">{item.isAll ? item.role : getRoleLabel(item.role)}</div>
          </div>
        </button>
      ))}
    </div>
  );
});
