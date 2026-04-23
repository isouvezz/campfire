export interface BreakoutRoom {
  id: string;
  name: string;
  participants: string[];
}

export interface BreakoutState {
  classId: string;
  rooms: BreakoutRoom[];
  mode: 'assigned' | 'self-select';
  timerEndsAt: number | null;
  instructorId: string;
}

export interface BreakoutClientEvents {
  'breakout:create': (payload: {
    classId: string;
    roomCount: number;
    mode: 'assigned' | 'self-select';
    durationMinutes?: number;
  }) => void;
  'breakout:assign': (payload: {
    classId: string;
    assignments: { roomId: string; userId: string }[];
  }) => void;
  'breakout:join': (payload: { classId: string; roomId: string }) => void;
  'breakout:leave': (payload: { classId: string }) => void;
  'breakout:help:request': (payload: { classId: string }) => void;
  'breakout:help:clear': (payload: { classId: string; userId: string }) => void;
  'breakout:broadcast': (payload: { classId: string; message: string }) => void;
  'breakout:close': (payload: { classId: string }) => void;
}

export interface BreakoutServerEvents {
  'breakout:created': (payload: BreakoutState) => void;
  'breakout:updated': (payload: BreakoutState) => void;
  'breakout:closed': (payload: { classId: string }) => void;
  'breakout:help:requested': (payload: { classId: string; userId: string; userName: string }) => void;
  'breakout:broadcast:received': (payload: { classId: string; message: string; from: string }) => void;
}
