export type AnimationState = 'walk_right' | 'walk_left' | 'idle_right' | 'idle_left';

export const SPRITE_FRAME_SIZE = 24;
export const SPRITE_RENDER_SCALE = 3;
export const SPRITE_RENDER_SIZE = SPRITE_FRAME_SIZE * SPRITE_RENDER_SCALE; // 72

// 9 fps walk/idle cycle (≈ animationSpeed 0.15 in PixiJS demo)
export const ANIMATION_FRAME_INTERVAL_MS = 1000 / 9;

// frame indices in the sprite sheet (single row, 24 frames total)
export const WALK_FRAMES = [4, 5, 6, 7, 8, 9];
export const IDLE_FRAMES = [0, 1, 2, 3];
