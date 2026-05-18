export interface MapPreset {
  id: string;
  label: string;
  imagePath: string;
  // CSS filter applied on canvas.drawImage of the map.
  // Placeholder until distinct map PNG assets are produced (spec §T6).
  mapFilter: string;
}

export interface CharacterPreset {
  id: string;
  label: string;
  spritePath: string;
  previewPath: string;
}

export const MAP_PRESETS: MapPreset[] = [
  { id: 'garden', label: '잔디밭', imagePath: '/lounge/world/map.png', mapFilter: 'none' },
  { id: 'cafe', label: '카페', imagePath: '/lounge/world/map.png', mapFilter: 'hue-rotate(30deg) saturate(1.2)' },
  { id: 'office', label: '사무실', imagePath: '/lounge/world/map.png', mapFilter: 'hue-rotate(200deg) saturate(0.6)' },
  { id: 'library', label: '도서관', imagePath: '/lounge/world/map.png', mapFilter: 'hue-rotate(40deg) saturate(0.8) brightness(0.9)' },
  { id: 'hub', label: '허브', imagePath: '/lounge/world/map.png', mapFilter: 'hue-rotate(270deg) saturate(1.1)' },
  { id: 'bootcamp', label: '부트캠프', imagePath: '/lounge/world/bootcamp_bg.png', mapFilter: 'none' },
];

export const CHARACTER_PRESETS: CharacterPreset[] = [
  { id: 'doux', label: 'Doux', spritePath: '/lounge/characters/doux.png', previewPath: '/lounge/characters/doux_preview.png' },
  { id: 'mort', label: 'Mort', spritePath: '/lounge/characters/mort.png', previewPath: '/lounge/characters/mort_preview.png' },
  { id: 'targ', label: 'Targ', spritePath: '/lounge/characters/targ.png', previewPath: '/lounge/characters/targ_preview.png' },
  { id: 'vita', label: 'Vita', spritePath: '/lounge/characters/vita.png', previewPath: '/lounge/characters/vita_preview.png' },
  // hue-variant presets — same sprites, distinct default hue shift (spec §2, §11)
  { id: 'doux_red', label: 'Doux Red', spritePath: '/lounge/characters/doux.png', previewPath: '/lounge/characters/doux_preview.png' },
  { id: 'mort_red', label: 'Mort Red', spritePath: '/lounge/characters/mort.png', previewPath: '/lounge/characters/mort_preview.png' },
  { id: 'targ_red', label: 'Targ Red', spritePath: '/lounge/characters/targ.png', previewPath: '/lounge/characters/targ_preview.png' },
  { id: 'vita_red', label: 'Vita Red', spritePath: '/lounge/characters/vita.png', previewPath: '/lounge/characters/vita_preview.png' },
];

const MAP_IDS = new Set(MAP_PRESETS.map((m) => m.id));
const CHARACTER_IDS = new Set(CHARACTER_PRESETS.map((c) => c.id));

export function isValidMapPreset(id: string): boolean {
  return MAP_IDS.has(id);
}

export function isValidCharacter(id: string): boolean {
  return CHARACTER_IDS.has(id);
}
