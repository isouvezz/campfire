'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { addHelpRequest, findMyBreakoutRoomId, matchesClassId, removeHelpRequest } from './_lib';

interface BreakoutRoom {
  id: string;
  name: string;
  participants: string[];
}

interface BreakoutConnection {
  token: string;
  livekitUrl: string;
  roomName: string;
}

export interface BreakoutRoomState {
  isActive: boolean;
  rooms: BreakoutRoom[];
  myRoomId: string | null;
  mode: 'assigned' | 'self-select';
  timerEndsAt: number | null;
  instructorId: string | null;
  helpRequests: string[];
  broadcastMessage: string | null;
  connection: BreakoutConnection | null;
}

export function useBreakoutRooms(socket: Socket | null, classId: string | null, currentUserId: string) {
  const [state, setState] = useState<BreakoutRoomState>({
    isActive: false,
    rooms: [],
    myRoomId: null,
    mode: 'self-select',
    timerEndsAt: null,
    instructorId: null,
    helpRequests: [],
    broadcastMessage: null,
    connection: null,
  });

  const socketRef = useRef(socket);
  socketRef.current = socket;

  // 소켓 이벤트 리스너
  useEffect(() => {
    if (!socket) return;

    function handleCreated(payload: { classId: string; rooms: BreakoutRoom[]; mode: 'assigned' | 'self-select'; timerEndsAt: number | null; instructorId: string }) {
      if (!matchesClassId(payload, classId)) return;
      setState((prev) => ({
        ...prev,
        isActive: true,
        rooms: payload.rooms,
        mode: payload.mode,
        timerEndsAt: payload.timerEndsAt,
        instructorId: payload.instructorId,
        myRoomId: null,
        connection: null,
        helpRequests: [],
        broadcastMessage: null,
      }));
    }

    function handleUpdated(payload: { classId: string; rooms: BreakoutRoom[]; mode: 'assigned' | 'self-select'; timerEndsAt: number | null; instructorId: string }) {
      if (!matchesClassId(payload, classId)) return;
      setState((prev) => ({
        ...prev,
        rooms: payload.rooms,
        myRoomId: findMyBreakoutRoomId(payload.rooms, currentUserId),
      }));
    }

    function handleClosed(payload: { classId: string }) {
      if (!matchesClassId(payload, classId)) return;
      setState({
        isActive: false,
        rooms: [],
        myRoomId: null,
        mode: 'self-select',
        timerEndsAt: null,
        instructorId: null,
        helpRequests: [],
        broadcastMessage: null,
        connection: null,
      });
    }

    function handleHelpRequested(payload: { classId: string; userId: string }) {
      if (!matchesClassId(payload, classId)) return;
      setState((prev) => ({
        ...prev,
        helpRequests: addHelpRequest(prev.helpRequests, payload.userId),
      }));
    }

    function handleBroadcast(payload: { classId: string; message: string }) {
      if (!matchesClassId(payload, classId)) return;
      setState((prev) => ({ ...prev, broadcastMessage: payload.message }));
      // 5초 후 자동 해제
      setTimeout(() => {
        setState((prev) => prev.broadcastMessage === payload.message ? { ...prev, broadcastMessage: null } : prev);
      }, 5000);
    }

    socket.on('breakout:created', handleCreated);
    socket.on('breakout:updated', handleUpdated);
    socket.on('breakout:closed', handleClosed);
    socket.on('breakout:help:requested', handleHelpRequested);
    socket.on('breakout:broadcast:received', handleBroadcast);

    return () => {
      socket.off('breakout:created', handleCreated);
      socket.off('breakout:updated', handleUpdated);
      socket.off('breakout:closed', handleClosed);
      socket.off('breakout:help:requested', handleHelpRequested);
      socket.off('breakout:broadcast:received', handleBroadcast);
    };
  }, [socket, classId, currentUserId]);

  // 내 룸이 바뀌면 LiveKit 토큰 가져오기
  useEffect(() => {
    if (!state.myRoomId || !classId) {
      setState((prev) => prev.connection ? { ...prev, connection: null } : prev);
      return;
    }

    let cancelled = false;
    fetch('/api/livekit/breakout-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId, breakoutRoomId: state.myRoomId }),
    })
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (cancelled || !json) return;
        setState((prev) => ({ ...prev, connection: json.data }));
      })
      .catch((err) => {
        // 토큰 발급 실패 시 connection이 null로 남아 학생은 빈 화면을 봄.
        // 최소 로깅으로 디버깅 가능하게 (사용자 피드백은 BreakoutRoomView 진입 후 lk error로 처리).
        console.warn('[breakout] token fetch 실패', err);
      });

    return () => { cancelled = true; };
  }, [state.myRoomId, classId]);

  const createBreakout = useCallback((roomCount: number, mode: 'assigned' | 'self-select', durationMinutes?: number) => {
    socketRef.current?.emit('breakout:create', { classId, roomCount, mode, durationMinutes });
  }, [classId]);

  const assignStudents = useCallback((assignments: { roomId: string; userId: string }[]) => {
    socketRef.current?.emit('breakout:assign', { classId, assignments });
  }, [classId]);

  const joinRoom = useCallback((roomId: string) => {
    socketRef.current?.emit('breakout:join', { classId, roomId });
  }, [classId]);

  const leaveRoom = useCallback(() => {
    socketRef.current?.emit('breakout:leave', { classId });
    setState((prev) => ({ ...prev, myRoomId: null, connection: null }));
  }, [classId]);

  const requestHelp = useCallback(() => {
    socketRef.current?.emit('breakout:help:request', { classId });
  }, [classId]);

  const clearHelp = useCallback((userId: string) => {
    socketRef.current?.emit('breakout:help:clear', { classId, userId });
    setState((prev) => ({ ...prev, helpRequests: removeHelpRequest(prev.helpRequests, userId) }));
  }, [classId]);

  const broadcast = useCallback((message: string) => {
    socketRef.current?.emit('breakout:broadcast', { classId, message });
  }, [classId]);

  const closeBreakout = useCallback(() => {
    socketRef.current?.emit('breakout:close', { classId });
  }, [classId]);

  return {
    ...state,
    createBreakout,
    assignStudents,
    joinRoom,
    leaveRoom,
    requestHelp,
    clearHelp,
    broadcast,
    closeBreakout,
  };
}
