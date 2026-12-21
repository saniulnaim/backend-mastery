import type { AuthUser } from '../auth/auth-user.js';

// The contract between client and server: every event name and its payload.
// Socket.IO uses these maps to type socket.on(...) and socket.emit(...),
// so a typo in an event name or a wrong payload is a compile error.

export interface ChatMessage {
  id: string;
  text: string;
  userId: number;
  name: string; // the sender's name, so clients can show "Alice" instead of an id
  sentAt: string; // ISO date
}

export interface Welcome {
  socketId: string;
  user: AuthUser;
  online: number;
  connectedAt: string;
}

// Someone connected or disconnected (login, logout, closed tab).
export interface Presence {
  userId: number;
  name: string;
  online: number; // users connected after this change (two tabs count once)
}

// Events the CLIENT emits and the SERVER listens to (@SubscribeMessage in the gateway).
export interface ClientToServerEvents {
  'message:send': (payload: { text: string }) => void;
  typing: (payload: { isTyping: boolean }) => void;
  leave: () => void;
}

// Events the SERVER emits and the CLIENT listens to.
export interface ServerToClientEvents {
  welcome: (payload: Welcome) => void;
  'auth:expired': () => void;
  'message:new': (message: ChatMessage) => void;
  typing: (payload: { userId: number; isTyping: boolean }) => void;
  'chat:error': (payload: { event: string; message: string }) => void;
  'user:joined': (payload: Presence) => void;
  'user:left': (payload: Presence) => void;
}
