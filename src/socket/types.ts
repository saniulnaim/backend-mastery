import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import type { AuthUser } from '../auth/auth-user.js';
import type { ClientToServerEvents, ServerToClientEvents } from './events.js';

// By default, Socket.IO doesn't know what is stored inside `socket.data`. It treats it as `any`.
// As a result, TypeScript cannot catch typos like `socket.data.usr.id`.
// So we describe its shape here.
export interface SocketData {
  user: AuthUser;
  name: string; // the user's display name, loaded once at handshake
  room: string; // the chat room this socket is in right now
  tokenExpiresAt: number; // ms timestamp from the JWT's exp claim
  connectedAt: number; // ms timestamp, for the welcome event and the logs
}

// Socket.IO's `Server` and `Socket` types have four generic type parameters.
// (1. client->server, 2. server->client, 3. server<->server events and 4. shape of SocketData).
export type AppServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

export type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;
