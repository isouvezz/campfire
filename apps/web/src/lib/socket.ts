'use client';

import { io, type Socket } from 'socket.io-client';

let socket: Socket | null = null;
let currentToken: string | null = null;

export function getSocket(token: string): Socket {
  // 토큰이 바뀌면 기존 소켓 폐기 후 새로 생성
  if (socket && currentToken === token) return socket;

  if (socket) {
    socket.disconnect();
  }

  currentToken = token;
  socket = io(process.env['NEXT_PUBLIC_API_URL'] ?? 'http://localhost:3001', {
    auth: { token },
    autoConnect: false,
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
  });

  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    socket.disconnect();
    socket = null;
    currentToken = null;
  }
}
