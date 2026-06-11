import type { DriveStep } from 'driver.js';

export interface TutorialContext {
  /** 강사/보조강사/매니저/ADMIN 등 강의 모더레이터 권한 */
  isModerator: boolean;
}

/** 캠프파이어 핵심 동선 5스텝. selector는 data-tour 또는 기존 id. 순수 함수. */
export function buildTutorialSteps(ctx: TutorialContext): DriveStep[] {
  return [
    {
      element: '[data-tour="channel-sidebar"]',
      popover: {
        title: '채널 둘러보기',
        description: '주제별 채널을 오가며 대화해요. 공지·질문 등 채널이 카테고리로 나뉘어 있어요.',
        side: 'right',
        align: 'start',
      },
    },
    {
      element: '[data-tour="lecture-entry"]',
      popover: {
        title: '강의 입장',
        description: ctx.isModerator
          ? '여기서 강의를 열고 입장해요. 강의가 닫혀 있으면 "열기"로 표시돼요.'
          : '강의는 여기서 입장해요. 강의가 열리면 LIVE로 표시돼요.',
        side: 'right',
        align: 'start',
      },
    },
    {
      element: '#chat-input-form',
      popover: {
        title: '메시지 보내기',
        description: '메시지를 입력하고 Enter로 보내요(줄바꿈은 Shift+Enter). 파일·이모지·투표도 추가할 수 있어요.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '#chat-input-form',
      popover: {
        title: '멘션',
        description: '`@`를 입력하면 사람·그룹·전체(@all)를 한 곳에서 멘션할 수 있어요. `#`은 채널을 멘션해요.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '[data-tour="activity-button"]',
      popover: {
        title: '내 활동',
        description: "나를 향한 멘션·스레드·DM은 여기 '내 활동'에 모여요.",
        side: 'bottom',
        align: 'end',
      },
    },
  ];
}
