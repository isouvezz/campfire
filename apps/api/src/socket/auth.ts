import type { Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

export interface SocketUser {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface AuthenticatedSocket extends Socket {
  user: SocketUser;
}

export function socketAuthMiddleware(socket: Socket, next: (err?: Error) => void): void {
  const token = socket.handshake.auth['token'] as string | undefined;

  if (!token) {
    next(new Error('Authentication required'));
    return;
  }

  try {
    const decoded = jwt.verify(token, config.auth.secret) as {
      id: string;
      name: string;
      email: string;
      role: string;
    };

    (socket as AuthenticatedSocket).user = {
      id: decoded.id,
      name: decoded.name,
      email: decoded.email,
      role: decoded.role,
    };

    next();
  } catch {
    next(new Error('Invalid token'));
  }
}
