'use client';
import { useEffect, useRef, useState } from 'react';
import { useLocalParticipant, useRemoteParticipants, useSpeakingParticipants } from '@livekit/components-react';
import { SPATIAL_DEFAULTS } from '../lib/spatial-defaults';
import type { Vec2 } from '../lib/geometry';
import type { RemotePositions } from '../controllers/RemoteCharactersController';
import type { AnimationState } from '../lib/animation-state';
import {
  SPRITE_FRAME_SIZE,
  SPRITE_RENDER_SIZE,
  ANIMATION_FRAME_INTERVAL_MS,
  WALK_FRAMES,
  IDLE_FRAMES,
} from '../lib/animation-state';
import { loadImage, getCachedImage } from '../lib/sprite-cache';
import { CHARACTER_PRESETS, MAP_PRESETS } from '../lib/lounge-presets';
import { isPowerUserLounge } from '../lib/role-utils';

interface ParticipantMetadata {
  loungeRole?: string;
  loungeCharacter?: string;
  loungeColorHue?: number;
}

function parseMetadata(raw: string | undefined): ParticipantMetadata {
  if (!raw) return {};
  try {
    return JSON.parse(raw) as ParticipantMetadata;
  } catch {
    return {};
  }
}

function resolveSpritePath(characterId: string | undefined): string {
  const id = characterId ?? 'doux';
  const preset = CHARACTER_PRESETS.find((c) => c.id === id);
  return preset?.spritePath ?? CHARACTER_PRESETS[0]?.spritePath ?? '/lounge/characters/doux.png';
}

function resolveMapPath(mapPreset: string | undefined, mapCustom: string | null | undefined): string {
  if (mapCustom) return mapCustom;
  const preset = MAP_PRESETS.find((m) => m.id === (mapPreset ?? 'garden'));
  return preset?.imagePath ?? '/lounge/world/map.png';
}

function resolveMapFilter(presetId: string | undefined, hasCustom: boolean): string {
  if (hasCustom) return 'none'; // custom uploads render as-is
  const p = MAP_PRESETS.find((m) => m.id === presetId);
  return p?.mapFilter ?? 'none';
}

interface DrawCharacterOpts {
  ctx: CanvasRenderingContext2D;
  px: number;
  py: number;
  animation: AnimationState;
  spritePath: string;
  colorHue: number;
  isSpeaking: boolean;
  name: string;
  now: number;
  megaphoneOn?: boolean;
  chatBubbleText?: string;
}

function drawSpeechBubble(ctx: CanvasRenderingContext2D, px: number, bubbleBottomY: number, text: string) {
  const FONT = '12px ui-sans-serif, system-ui';
  const PADDING = 6;
  const MAX_CHARS_PER_LINE = 16;
  const MAX_LINES = 3;
  const LINE_HEIGHT = 16;

  ctx.save();
  ctx.font = FONT;

  // Word-wrap: split into lines of MAX_CHARS_PER_LINE
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length > MAX_CHARS_PER_LINE && current.length > 0) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
    if (lines.length === MAX_LINES) break;
  }
  if (current && lines.length < MAX_LINES) lines.push(current);

  // Ellipsis on last line if truncated
  {
    const last = lines[MAX_LINES - 1];
    if (lines.length === MAX_LINES && last && last.length > MAX_CHARS_PER_LINE) {
      lines[MAX_LINES - 1] = last.slice(0, MAX_CHARS_PER_LINE - 1) + '…';
    }
  }

  const maxWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const bubbleW = maxWidth + PADDING * 2;
  const bubbleH = lines.length * LINE_HEIGHT + PADDING * 2;
  const bubbleX = px - bubbleW / 2;
  const bubbleY = bubbleBottomY - bubbleH;

  const r = 6;
  ctx.beginPath();
  ctx.moveTo(bubbleX + r, bubbleY);
  ctx.lineTo(bubbleX + bubbleW - r, bubbleY);
  ctx.arcTo(bubbleX + bubbleW, bubbleY, bubbleX + bubbleW, bubbleY + r, r);
  ctx.lineTo(bubbleX + bubbleW, bubbleY + bubbleH - r);
  ctx.arcTo(bubbleX + bubbleW, bubbleY + bubbleH, bubbleX + bubbleW - r, bubbleY + bubbleH, r);
  ctx.lineTo(bubbleX + r, bubbleY + bubbleH);
  ctx.arcTo(bubbleX, bubbleY + bubbleH, bubbleX, bubbleY + bubbleH - r, r);
  ctx.lineTo(bubbleX, bubbleY + r);
  ctx.arcTo(bubbleX, bubbleY, bubbleX + r, bubbleY, r);
  ctx.closePath();

  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill();
  ctx.strokeStyle = '#3a3c43';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = '#1e1f22';
  ctx.font = FONT;
  ctx.textAlign = 'center';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i] ?? '', px, bubbleY + PADDING + (i + 1) * LINE_HEIGHT - 4);
  }

  ctx.restore();
}

function drawCharacter({ ctx, px, py, animation, spritePath, colorHue, isSpeaking, name, now, megaphoneOn, chatBubbleText }: DrawCharacterOpts) {
  const sprite = getCachedImage(spritePath);
  if (!sprite) {
    loadImage(spritePath).catch(() => {});
    return;
  }

  const isWalk = animation.startsWith('walk_');
  const frames = isWalk ? WALK_FRAMES : IDLE_FRAMES;
  const frameCount = frames.length;
  const i = Math.floor(now / ANIMATION_FRAME_INTERVAL_MS) % frameCount;
  const frameIdx = frames[i] ?? 0;

  const facingLeft = animation === 'walk_left' || animation === 'idle_left';
  const half = SPRITE_RENDER_SIZE / 2;

  ctx.save();
  if (colorHue !== 0) {
    ctx.filter = `hue-rotate(${colorHue}deg)`;
  }
  if (facingLeft) {
    ctx.translate(px, py);
    ctx.scale(-1, 1);
    ctx.drawImage(
      sprite,
      frameIdx * SPRITE_FRAME_SIZE, 0,
      SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE,
      -half, -half,
      SPRITE_RENDER_SIZE, SPRITE_RENDER_SIZE,
    );
  } else {
    ctx.drawImage(
      sprite,
      frameIdx * SPRITE_FRAME_SIZE, 0,
      SPRITE_FRAME_SIZE, SPRITE_FRAME_SIZE,
      px - half, py - half,
      SPRITE_RENDER_SIZE, SPRITE_RENDER_SIZE,
    );
  }
  ctx.filter = 'none';
  ctx.restore();

  // P1: speaking ring pulse — drawn after sprite but before text overlays
  if (isSpeaking) {
    const r0 = SPRITE_RENDER_SIZE / 2 + 4 + 4 * Math.sin((now % 1000) / 1000 * 2 * Math.PI);
    ctx.save();
    ctx.beginPath();
    ctx.arc(px, py, r0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(34, 197, 94, 0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  // Draw speech bubble above the character (bottom of bubble at py - half - 22)
  if (chatBubbleText) {
    drawSpeechBubble(ctx, px, py - half - 22, chatBubbleText);
  }

  if (megaphoneOn) {
    ctx.font = '16px serif';
    ctx.textAlign = 'center';
    ctx.fillText('📣', px, py - half - 22);
  }

  const labelY = py - half - 8;
  ctx.font = 'bold 14px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeText(name, px, labelY);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, px, labelY);
  ctx.textAlign = 'start';
}

interface Props {
  myPosition: Vec2;
  remotePositions: RemotePositions;
  myAnimation: AnimationState;
  remoteAnimations: Map<string, AnimationState>;
  megaphoneOn?: boolean;
  remoteMegaphones?: Map<string, boolean>;
  /** T2: local user's lounge role for power-user gating */
  loungeRole: string;
  /** T2: called when management role user clicks the canvas — world coords */
  onTeleport?: (pos: Vec2) => void;
  /** T3: zoom out mode — shows entire map at 0.4× scale */
  zoomedOut?: boolean;
  /** T4: area listen drag-select mode */
  areaListenMode?: boolean;
  /** T4: emitted when user finishes a drag selection */
  onAreaListenSelected?: (box: { minX: number; maxX: number; minY: number; maxY: number }) => void;
  /** T5: custom map URL (overrides preset) */
  mapPreset?: string;
  mapCustom?: string | null;
  /** F2: ephemeral chat bubbles keyed by participant identity */
  chatBubbles?: Map<string, { text: string; expiresAt: number }>;
  /** PIP 같은 mini 캔버스에서 좌표·"조감 모드" 오버레이를 숨김 */
  hideCoordOverlay?: boolean;
}

const ZOOM_SCALE = 0.4;

export function LoungeViewport({
  myPosition,
  remotePositions,
  myAnimation,
  remoteAnimations,
  megaphoneOn,
  remoteMegaphones,
  loungeRole,
  onTeleport,
  zoomedOut = false,
  areaListenMode = false,
  onAreaListenSelected,
  mapPreset,
  mapCustom,
  chatBubbles,
  hideCoordOverlay = false,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1280, h: 720 });
  const { localParticipant } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants({});
  const speaking = useSpeakingParticipants();
  const rafRef = useRef<number | null>(null);

  // F1: Linear interpolation for remote character positions between 100ms broadcast ticks
  const prevPositionsRef = useRef<Map<string, Vec2>>(new Map());
  const targetPositionsRef = useRef<Map<string, { pos: Vec2; ts: number }>>(new Map());

  // Area listen drag state
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const dragEnd = useRef<{ x: number; y: number } | null>(null);
  const isDragging = useRef(false);

  // F1/F2: store current zoom transform so pointer handlers can un-transform
  const transformRef = useRef<{ tx: number; ty: number; scale: number }>({ tx: 0, ty: 0, scale: 1 });

  const isPowerUser = isPowerUserLounge(loungeRole);

  // Keep a mutable ref with all render state so the RAF loop always sees current values
  const renderState = useRef({
    myPosition,
    remotePositions,
    myAnimation,
    remoteAnimations,
    viewportSize,
    remoteParticipants,
    localParticipant,
    speaking,
    megaphoneOn: megaphoneOn ?? false,
    remoteMegaphones: remoteMegaphones ?? new Map<string, boolean>(),
    zoomedOut,
    areaListenDragStart: dragStart.current,
    areaListenDragEnd: dragEnd.current,
    mapPreset,
    mapCustom,
    chatBubbles: chatBubbles ?? new Map<string, { text: string; expiresAt: number }>(),
    hideCoordOverlay,
  });

  renderState.current = {
    myPosition,
    remotePositions,
    myAnimation,
    remoteAnimations,
    viewportSize,
    remoteParticipants,
    localParticipant,
    speaking,
    megaphoneOn: megaphoneOn ?? false,
    remoteMegaphones: remoteMegaphones ?? new Map<string, boolean>(),
    zoomedOut,
    areaListenDragStart: dragStart.current,
    areaListenDragEnd: dragEnd.current,
    mapPreset,
    mapCustom,
    chatBubbles: chatBubbles ?? new Map<string, { text: string; expiresAt: number }>(),
    hideCoordOverlay,
  };

  // Eager-load map image
  useEffect(() => {
    const path = resolveMapPath(mapPreset, mapCustom);
    loadImage(path).catch(() => {});
  }, [mapPreset, mapCustom]);

  // Eager-load all character sprites
  useEffect(() => {
    CHARACTER_PRESETS.forEach((p) => {
      loadImage(p.spritePath).catch(() => {});
    });
  }, []);

  useEffect(() => {
    if (!wrapperRef.current) return;
    const el = wrapperRef.current;
    const obs = new ResizeObserver(() => {
      setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    });
    obs.observe(el);
    setViewportSize({ w: el.clientWidth, h: el.clientHeight });
    return () => obs.disconnect();
  }, []);

  // F1: Track remote position updates so the RAF loop can interpolate between broadcast ticks
  useEffect(() => {
    const now = performance.now();
    for (const [id, pos] of remotePositions.entries()) {
      const existing = targetPositionsRef.current.get(id);
      if (existing) {
        // Move current target to prev before setting new target
        prevPositionsRef.current.set(id, existing.pos);
      } else {
        // First arrival: prev = target (no interpolation yet)
        prevPositionsRef.current.set(id, { x: pos.x, y: pos.y });
      }
      targetPositionsRef.current.set(id, { pos: { x: pos.x, y: pos.y }, ts: now });
    }
    // Clean up participants who left
    for (const id of Array.from(prevPositionsRef.current.keys())) {
      if (!remotePositions.has(id)) {
        prevPositionsRef.current.delete(id);
        targetPositionsRef.current.delete(id);
      }
    }
  }, [remotePositions]);

  // RAF render loop
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;

    function render() {
      if (!c) return;
      const {
        myPosition: mp,
        remotePositions: rp,
        myAnimation: ma,
        remoteAnimations: ra,
        viewportSize: vs,
        remoteParticipants: remotes,
        localParticipant: local,
        speaking: speakingList,
        megaphoneOn: myMegaphone,
        remoteMegaphones: remMegas,
        zoomedOut: zoomed,
        areaListenDragStart: ds,
        areaListenDragEnd: de,
        mapPreset: mp2,
        mapCustom: mc,
        chatBubbles: bubbles,
        hideCoordOverlay: hideCoord,
      } = renderState.current;

      const speakingSet = new Set(speakingList.map((p) => p.identity));

      c.width = vs.w;
      c.height = vs.h;
      const ctx = c.getContext('2d');
      if (!ctx) return;

      const { mapWidth, mapHeight, maxHearableDistance } = SPATIAL_DEFAULTS;
      const mapPath = resolveMapPath(mp2, mc);

      if (zoomed) {
        // F1: Zoom-out mode — center the world in the viewport
        const tx = vs.w / 2 - mp.x * ZOOM_SCALE;
        const ty = vs.h / 2 - mp.y * ZOOM_SCALE;
        transformRef.current = { tx, ty, scale: ZOOM_SCALE };
        ctx.setTransform(ZOOM_SCALE, 0, 0, ZOOM_SCALE, tx, ty);

        ctx.imageSmoothingEnabled = true;
        const mapFilter = resolveMapFilter(mp2, !!mc);
        ctx.filter = mapFilter;
        const mapImg = getCachedImage(mapPath);
        if (mapImg) {
          ctx.drawImage(mapImg, 0, 0, mapWidth, mapHeight);
        } else {
          ctx.fillStyle = '#2a2c33';
          ctx.fillRect(0, 0, mapWidth, mapHeight);
        }
        ctx.filter = 'none';
        ctx.imageSmoothingEnabled = false;

        // EarshotRadius at my world position
        ctx.beginPath();
        ctx.arc(mp.x, mp.y, maxHearableDistance, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fill();

        ctx.strokeStyle = '#3a3c43';
        ctx.lineWidth = 2;
        ctx.strokeRect(0, 0, mapWidth, mapHeight);

        const now = performance.now();

        // F1: build interpolated positions for y-sort and rendering
        const interpolated = new Map<string, Vec2>();
        for (const [id, pos] of rp.entries()) {
          const target = targetPositionsRef.current.get(id);
          const prev = prevPositionsRef.current.get(id) ?? pos;
          if (target) {
            const t = Math.min(1, (now - target.ts) / 100);
            interpolated.set(id, {
              x: prev.x + (target.pos.x - prev.x) * t,
              y: prev.y + (target.pos.y - prev.y) * t,
            });
          } else {
            interpolated.set(id, pos);
          }
        }

        const sortedRemotes = [...interpolated.entries()].sort(([, a], [, b]) => a.y - b.y);
        for (const [identity, ipos] of sortedRemotes) {
          const participant = remotes.find((p) => p.identity === identity);
          const meta = parseMetadata(participant?.metadata);
          const spritePath = resolveSpritePath(meta.loungeCharacter);
          const colorHue = meta.loungeColorHue ?? 0;
          const animation = ra.get(identity) ?? 'idle_right';
          drawCharacter({
            ctx,
            px: ipos.x,
            py: ipos.y,
            animation,
            spritePath,
            colorHue,
            isSpeaking: speakingSet.has(identity),
            name: participant?.name ?? identity,
            now,
            megaphoneOn: remMegas.get(identity) ?? false,
            chatBubbleText: bubbles.get(identity)?.text,
          });
        }

        const myMeta = parseMetadata(local?.metadata);
        const mySpritePath = resolveSpritePath(myMeta.loungeCharacter);
        const myColorHue = myMeta.loungeColorHue ?? 0;
        drawCharacter({
          ctx,
          px: mp.x,
          py: mp.y,
          animation: ma,
          spritePath: mySpritePath,
          colorHue: myColorHue,
          isSpeaking: speakingSet.has(local?.identity ?? ''),
          name: local?.name ?? '나',
          now,
          megaphoneOn: myMegaphone,
          chatBubbleText: local ? bubbles.get(local.identity)?.text : undefined,
        });

        // Area listen drag selection overlay (world coords)
        if (ds && de) {
          ctx.strokeStyle = '#fb923c'; // orange-400
          ctx.lineWidth = 2 / ZOOM_SCALE;
          ctx.strokeRect(
            Math.min(ds.x, de.x),
            Math.min(ds.y, de.y),
            Math.abs(de.x - ds.x),
            Math.abs(de.y - ds.y),
          );
        }

        ctx.setTransform(1, 0, 0, 1, 0, 0);

        // Coordinate overlay (screen coords) — bottom-right. PIP mini-canvas에선 숨김.
        if (!hideCoord) {
          ctx.font = '12px ui-monospace, monospace';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(161,161,170,0.9)';
          ctx.fillText(`(x: ${Math.round(mp.x)}, y: ${Math.round(mp.y)}) [조감 모드]`, vs.w - 12, vs.h - 12);
          ctx.textAlign = 'start';
          ctx.textBaseline = 'alphabetic';
        }
      } else {
        // Normal mode: camera follow
        const camX = Math.max(0, Math.min(mapWidth - vs.w, mp.x - vs.w / 2));
        const camY = Math.max(0, Math.min(mapHeight - vs.h, mp.y - vs.h / 2));

        ctx.imageSmoothingEnabled = true;
        const mapFilter = resolveMapFilter(mp2, !!mc);
        ctx.filter = mapFilter;
        const mapImg = getCachedImage(mapPath);
        if (mapImg) {
          ctx.drawImage(mapImg, -camX, -camY, mapWidth, mapHeight);
        } else {
          ctx.fillStyle = '#2a2c33';
          ctx.fillRect(0, 0, vs.w, vs.h);
        }
        ctx.filter = 'none';
        ctx.imageSmoothingEnabled = false;

        const mySX = mp.x - camX;
        const mySY = mp.y - camY;
        ctx.beginPath();
        ctx.arc(mySX, mySY, maxHearableDistance, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.10)';
        ctx.fill();

        ctx.strokeStyle = '#3a3c43';
        ctx.lineWidth = 2;
        ctx.strokeRect(-camX, -camY, mapWidth, mapHeight);

        const now = performance.now();

        // F1: build interpolated positions for y-sort and rendering
        const interpolated = new Map<string, Vec2>();
        for (const [id, pos] of rp.entries()) {
          const target = targetPositionsRef.current.get(id);
          const prev = prevPositionsRef.current.get(id) ?? pos;
          if (target) {
            const t = Math.min(1, (now - target.ts) / 100);
            interpolated.set(id, {
              x: prev.x + (target.pos.x - prev.x) * t,
              y: prev.y + (target.pos.y - prev.y) * t,
            });
          } else {
            interpolated.set(id, pos);
          }
        }

        const sortedRemotes = [...interpolated.entries()].sort(([, a], [, b]) => a.y - b.y);
        for (const [identity, ipos] of sortedRemotes) {
          const participant = remotes.find((p) => p.identity === identity);
          const meta = parseMetadata(participant?.metadata);
          const spritePath = resolveSpritePath(meta.loungeCharacter);
          const colorHue = meta.loungeColorHue ?? 0;
          const animation = ra.get(identity) ?? 'idle_right';
          drawCharacter({
            ctx,
            px: ipos.x - camX,
            py: ipos.y - camY,
            animation,
            spritePath,
            colorHue,
            isSpeaking: speakingSet.has(identity),
            name: participant?.name ?? identity,
            now,
            megaphoneOn: remMegas.get(identity) ?? false,
            chatBubbleText: bubbles.get(identity)?.text,
          });
        }

        drawCharacter({
          ctx,
          px: mySX,
          py: mySY,
          animation: ma,
          spritePath: resolveSpritePath(parseMetadata(local?.metadata).loungeCharacter),
          colorHue: parseMetadata(local?.metadata).loungeColorHue ?? 0,
          isSpeaking: speakingSet.has(local?.identity ?? ''),
          name: local?.name ?? '나',
          now,
          megaphoneOn: myMegaphone,
          chatBubbleText: local ? bubbles.get(local.identity)?.text : undefined,
        });

        // Area listen drag selection overlay (screen coords)
        if (ds && de) {
          const dsSX = ds.x - camX;
          const dsSY = ds.y - camY;
          const deSX = de.x - camX;
          const deSY = de.y - camY;
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 2;
          ctx.strokeRect(
            Math.min(dsSX, deSX),
            Math.min(dsSY, deSY),
            Math.abs(deSX - dsSX),
            Math.abs(deSY - dsSY),
          );
        }

        if (!hideCoord) {
          ctx.font = '12px ui-monospace, monospace';
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillStyle = 'rgba(161,161,170,0.9)';
          ctx.fillText(`(x: ${Math.round(mp.x)}, y: ${Math.round(mp.y)})`, vs.w - 12, vs.h - 12);
          ctx.textAlign = 'start';
          ctx.textBaseline = 'alphabetic';
        }
      }

      rafRef.current = requestAnimationFrame(render);
    }

    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  // Pointer event handlers for teleport + area listen
  // F2: in zoom mode, use transformRef (tx/ty/scale) set by the RAF loop for accurate un-transform
  function screenToWorld(clientX: number, clientY: number, rect: DOMRect): { x: number; y: number } {
    const { mapWidth, mapHeight } = SPATIAL_DEFAULTS;
    const vs = renderState.current.viewportSize;
    if (zoomedOut) {
      const { tx, ty, scale } = transformRef.current;
      return {
        x: (clientX - rect.left - tx) / scale,
        y: (clientY - rect.top - ty) / scale,
      };
    }
    return {
      x: clientX - rect.left + Math.max(0, Math.min(mapWidth - vs.w, myPosition.x - vs.w / 2)),
      y: clientY - rect.top + Math.max(0, Math.min(mapHeight - vs.h, myPosition.y - vs.h / 2)),
    };
  }

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    // Area listen drag — power-user only
    if (areaListenMode && isPowerUser) {
      isDragging.current = true;
      const worldPos = screenToWorld(e.clientX, e.clientY, rect);
      dragStart.current = worldPos;
      dragEnd.current = worldPos;
      canvas.setPointerCapture(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging.current || !areaListenMode || !isPowerUser) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    dragEnd.current = screenToWorld(e.clientX, e.clientY, rect);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (areaListenMode && isPowerUser && isDragging.current) {
      // Finish area-listen drag selection
      isDragging.current = false;
      const ds = dragStart.current;
      const de = dragEnd.current;
      if (ds && de && onAreaListenSelected) {
        onAreaListenSelected({
          minX: Math.min(ds.x, de.x),
          maxX: Math.max(ds.x, de.x),
          minY: Math.min(ds.y, de.y),
          maxY: Math.max(ds.y, de.y),
        });
      }
      dragStart.current = null;
      dragEnd.current = null;
    } else if (!areaListenMode && onTeleport) {
      // Walk-to click — all users
      onTeleport(screenToWorld(e.clientX, e.clientY, rect));
    }
  };

  return (
    <div ref={wrapperRef} className="relative h-full w-full overflow-hidden bg-[#1e1f22]">
      <canvas
        ref={canvasRef}
        className="block h-full w-full cursor-crosshair"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      />
    </div>
  );
}
