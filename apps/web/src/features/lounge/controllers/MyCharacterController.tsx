'use client';
import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { Vec2 } from '../lib/geometry';
import type { AnimationState } from '../lib/animation-state';

const WALK_ARRIVAL_THRESHOLD_PX = 4;

interface Props {
  inputs: { dx: number; dy: number };
  myPosition: Vec2;
  setMyPosition: Dispatch<SetStateAction<Vec2>>;
  setMyAnimation: Dispatch<SetStateAction<AnimationState>>;
  /** When false, keyboard-driven movement is suppressed (pip mode — user's keys belong to the active tab) */
  enabled?: boolean;
  /** Walk-to target set by canvas click. null = no active walk target. */
  walkTarget?: Vec2 | null;
  /** Called when walkTarget is consumed (keyboard override or arrival). */
  clearWalkTarget?: () => void;
}

export function MyCharacterController({ inputs, myPosition, setMyPosition, setMyAnimation, enabled = true, walkTarget, clearWalkTarget }: Props) {
  const inputRef = useRef(inputs);
  inputRef.current = inputs;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const walkTargetRef = useRef<Vec2 | null>(walkTarget ?? null);
  walkTargetRef.current = walkTarget ?? null;
  const clearWalkTargetRef = useRef(clearWalkTarget);
  clearWalkTargetRef.current = clearWalkTarget;

  // Track current position in a ref so the RAF tick can read it without closure stale values
  const myPositionRef = useRef<Vec2>(myPosition);
  myPositionRef.current = myPosition;

  const rafRef = useRef<number | null>(null);
  const lastFrameTime = useRef<number | null>(null);
  // Track last facing direction to preserve it when moving vertically or stopping
  const lastFacingRef = useRef<'right' | 'left'>('right');
  // Track last animation value to avoid redundant setState calls every tick
  const lastAnimationRef = useRef<AnimationState>('idle_right');

  useEffect(() => {
    function tick(now: number) {
      const last = lastFrameTime.current ?? now;
      const dt = (now - last) / 1000;
      lastFrameTime.current = now;

      // In pip mode, treat inputs as zero so the character stays still
      const rawInputs = enabledRef.current ? inputRef.current : { dx: 0, dy: 0 };
      const { dx, dy } = rawInputs;
      const isKeyboardMoving = Math.sqrt(dx * dx + dy * dy) > 0.01;

      if (isKeyboardMoving) {
        // Keyboard input takes priority — cancel any active walk target
        if (walkTargetRef.current !== null) {
          walkTargetRef.current = null;
          clearWalkTargetRef.current?.();
        }

        const mag = Math.sqrt(dx * dx + dy * dy);
        const speed = SPATIAL_DEFAULTS.moveSpeedPxPerSec;
        const vx = (dx / mag) * speed * dt;
        const vy = (dy / mag) * speed * dt;
        setMyPosition((prev) => {
          const next = {
            x: Math.max(SPATIAL_DEFAULTS.walkableBounds.minX, Math.min(SPATIAL_DEFAULTS.walkableBounds.maxX, prev.x + vx)),
            y: Math.max(SPATIAL_DEFAULTS.walkableBounds.minY, Math.min(SPATIAL_DEFAULTS.walkableBounds.maxY, prev.y + vy)),
          };
          myPositionRef.current = next;
          return next;
        });

        if (dx > 0) lastFacingRef.current = 'right';
        else if (dx < 0) lastFacingRef.current = 'left';

        const nextAnimation: AnimationState = `walk_${lastFacingRef.current}`;
        if (lastAnimationRef.current !== nextAnimation) {
          lastAnimationRef.current = nextAnimation;
          setMyAnimation(nextAnimation);
        }
      } else if (walkTargetRef.current !== null) {
        // Walk-to mode — move towards target at moveSpeedPxPerSec
        const target = walkTargetRef.current;
        const pos = myPositionRef.current;
        const tdx = target.x - pos.x;
        const tdy = target.y - pos.y;
        const dist = Math.sqrt(tdx * tdx + tdy * tdy);

        if (dist < WALK_ARRIVAL_THRESHOLD_PX) {
          // Arrived — snap and clear target
          setMyPosition(target);
          myPositionRef.current = target;
          walkTargetRef.current = null;
          clearWalkTargetRef.current?.();

          const nextAnimation: AnimationState = `idle_${lastFacingRef.current}`;
          if (lastAnimationRef.current !== nextAnimation) {
            lastAnimationRef.current = nextAnimation;
            setMyAnimation(nextAnimation);
          }
        } else {
          const speed = SPATIAL_DEFAULTS.moveSpeedPxPerSec;
          const step = speed * dt;
          const ratio = Math.min(step / dist, 1);
          const nx = Math.max(SPATIAL_DEFAULTS.walkableBounds.minX, Math.min(SPATIAL_DEFAULTS.walkableBounds.maxX, pos.x + tdx * ratio));
          const ny = Math.max(SPATIAL_DEFAULTS.walkableBounds.minY, Math.min(SPATIAL_DEFAULTS.walkableBounds.maxY, pos.y + tdy * ratio));
          const next = { x: nx, y: ny };
          setMyPosition(next);
          myPositionRef.current = next;

          // Update facing from horizontal direction
          if (tdx > 0) lastFacingRef.current = 'right';
          else if (tdx < 0) lastFacingRef.current = 'left';

          const nextAnimation: AnimationState = `walk_${lastFacingRef.current}`;
          if (lastAnimationRef.current !== nextAnimation) {
            lastAnimationRef.current = nextAnimation;
            setMyAnimation(nextAnimation);
          }
        }
      } else {
        // Idle
        const nextAnimation: AnimationState = `idle_${lastFacingRef.current}`;
        if (lastAnimationRef.current !== nextAnimation) {
          lastAnimationRef.current = nextAnimation;
          setMyAnimation(nextAnimation);
        }
      }

      rafRef.current = requestAnimationFrame(tick);
    }
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      lastFrameTime.current = null;
    };
  }, [setMyPosition, setMyAnimation]);

  return null;
}
