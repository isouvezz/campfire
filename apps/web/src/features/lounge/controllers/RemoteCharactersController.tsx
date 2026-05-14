'use client';
import type { Vec2 } from '../lib/geometry';

/**
 * 원격 캐릭터 좌표 type. PositionSyncController가 Map<identity, Vec2>로 부모에 전달.
 */
export type RemotePositions = Map<string, Vec2>;
