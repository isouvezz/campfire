import { describe, it, expect } from 'vitest';
import { MAP_PRESETS, CHARACTER_PRESETS, isValidMapPreset, isValidCharacter } from './lounge-presets';

describe('lounge-presets', () => {
  it('맵 프리셋 5종', () => {
    expect(MAP_PRESETS.length).toBe(5);
    expect(MAP_PRESETS.map((m) => m.id)).toEqual(['garden', 'cafe', 'office', 'library', 'hub']);
  });

  it('맵 프리셋 imagePath 실제 경로 설정', () => {
    expect(MAP_PRESETS[0]?.imagePath).toBe('/lounge/world/map.png');
  });

  it('맵 프리셋 각각 mapFilter string 보유', () => {
    for (const preset of MAP_PRESETS) {
      expect(typeof preset.mapFilter).toBe('string');
      expect(preset.mapFilter.length).toBeGreaterThan(0);
    }
  });

  it('garden 프리셋은 필터 없음(none)', () => {
    const garden = MAP_PRESETS.find((m) => m.id === 'garden');
    expect(garden?.mapFilter).toBe('none');
  });

  it('non-garden 프리셋은 hue-rotate 포함', () => {
    const nonGarden = MAP_PRESETS.filter((m) => m.id !== 'garden');
    for (const preset of nonGarden) {
      expect(preset.mapFilter).toContain('hue-rotate');
    }
  });

  it('캐릭터 프리셋 8종 (4 기본 + 4 hue 변형)', () => {
    expect(CHARACTER_PRESETS.length).toBe(8);
    expect(CHARACTER_PRESETS[0]?.id).toBe('doux');
  });

  it('캐릭터 프리셋 경로 설정', () => {
    const doux = CHARACTER_PRESETS[0];
    expect(doux?.spritePath).toBe('/lounge/characters/doux.png');
    expect(doux?.previewPath).toBe('/lounge/characters/doux_preview.png');
  });

  it('isValidMapPreset', () => {
    expect(isValidMapPreset('garden')).toBe(true);
    expect(isValidMapPreset('unknown')).toBe(false);
  });

  it('isValidCharacter', () => {
    expect(isValidCharacter('doux')).toBe(true);
    expect(isValidCharacter('doux_red')).toBe(true);
    expect(isValidCharacter('char-99')).toBe(false);
  });
});
