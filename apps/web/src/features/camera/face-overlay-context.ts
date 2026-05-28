'use client';

import { createContext } from 'react';
import type { FaceOverlayState } from './lib/face-detect-lib';

/** FullRoomBody가 본인 얼굴 검출 상태를 자식 타일들에 공유. null이면 미제공(오버레이 안 그림). */
export const LocalFaceContext = createContext<FaceOverlayState | null>(null);
