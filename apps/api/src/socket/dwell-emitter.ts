import type { Server } from 'socket.io';
import type { DwellUpdateEventDto } from '@campfire/shared';

/**
 * Broadcast a dwell open/close event to the appropriate room.
 * classId != null → 'class:{classId}' room. classId == null (DM) → 'user:{userId}' room
 * (the user has joined this room on first socket connect in presence-handler).
 */
export function emitDwellUpdate(io: Server, evt: DwellUpdateEventDto): void {
  if (evt.classId) {
    io.to(`class:${evt.classId}`).emit('dwell:update', evt);
  } else {
    io.to(`user:${evt.userId}`).emit('dwell:update', evt);
  }
}
