import type { AuthUser } from '../auth/auth-user.js';

// The contract between client and server: every event name and its payload.
// Socket.IO uses these maps to type socket.on(...) and socket.emit(...),
// so a typo in an event name or a wrong payload is a compile error.

export interface Welcome {
  socketId: string;
  user: AuthUser;
  online: number;
  connectedAt: string;
}

// Events the CLIENT emits and the SERVER listens to (@SubscribeMessage in the gateway).
export interface ClientToServerEvents {
  leave: () => void;
}

// Events the SERVER emits and the CLIENT listens to.
export interface ServerToClientEvents {
  welcome: (payload: Welcome) => void;
  'auth:expired': () => void;
}
