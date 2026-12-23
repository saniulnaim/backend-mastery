import type { AuthUser } from '../auth/auth-user.js';

// The contract between client and server: every event name and its payload.
// Socket.IO uses these maps to type socket.on(...) and socket.emit(...),
// so a typo in an event name or a wrong payload is a compile error.

export interface ChatMessage {
  id: string;
  text: string;
  userId: number;
  name: string; // the sender's name, so clients can show "Alice" instead of an id
  room: string; // the room it was sent to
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

// Someone came into or left the room you are in (switched rooms, or closed a tab
// while still online in another one; a full logout sends only user:left).
// Sent once per user: a second tab in the same room sends no notice.
export interface RoomPresence {
  userId: number;
  name: string;
  room: string;
}

// One entry of the room list. Only counts: everyone gets this list,
// so it must not say who is in rooms they are not in.
export interface RoomInfo {
  name: string;
  online: number; // people in this room right now (two tabs count once)
}

export interface RoomMember {
  userId: number;
  name: string;
}

// Who is in one room. Sent only to the sockets in that room.
export interface RoomMembers {
  room: string;
  members: RoomMember[]; // each user once, even with two tabs open
}

// Events the CLIENT emits and the SERVER listens to (@SubscribeMessage in the gateway).
export interface ClientToServerEvents {
  'message:send': (payload: { text: string }) => void;
  typing: (payload: { isTyping: boolean }) => void;
  leave: () => void;
  'room:join': (payload: { room: string }) => void;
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
  'room:changed': (payload: { room: string }) => void; // only to the socket that switched
  'room:user-joined': (payload: RoomPresence) => void; // to the others in the new room
  'room:user-left': (payload: RoomPresence) => void; // to the others in the old room, on switch or disconnect
  'rooms:update': (rooms: RoomInfo[]) => void; // to everyone, whenever the counts change
  'room:members': (payload: RoomMembers) => void; // only to the sockets in that room
}
