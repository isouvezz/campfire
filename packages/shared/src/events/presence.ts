export type PresenceStatus = 'online' | 'offline';

export interface PresencePayload {
  userId: string;
  status: PresenceStatus;
}

export interface PresenceServerEvents {
  'presence:update': (payload: PresencePayload) => void;
  'presence:list': (users: PresencePayload[]) => void;
}
