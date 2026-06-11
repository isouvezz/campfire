import { describe, it, expect } from 'vitest';
import { buildTutorialSteps } from '../steps';

describe('buildTutorialSteps', () => {
  it('5개 스텝 + selector 형식', () => {
    const steps = buildTutorialSteps({ isModerator: false });
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.element)).toEqual([
      '[data-tour="channel-sidebar"]',
      '[data-tour="lecture-entry"]',
      '#chat-input-form',
      '#chat-input-form',
      '[data-tour="activity-button"]',
    ]);
  });
  it('강의 스텝 문구가 역할에 따라 다름', () => {
    const student = buildTutorialSteps({ isModerator: false })[1]!.popover!.description;
    const mod = buildTutorialSteps({ isModerator: true })[1]!.popover!.description;
    expect(student).toContain('입장');
    expect(mod).toContain('열고');
    expect(student).not.toEqual(mod);
  });
  it('멘션 스텝은 @ 단일 안내(@@ 아님)', () => {
    const mention = buildTutorialSteps({ isModerator: false })[3]!.popover!.description;
    expect(mention).toContain('@');
    expect(mention).not.toContain('@@');
  });
});
