import { Injectable, inject, signal } from '@angular/core';
import { Socket, io } from 'socket.io-client';

import { API_URL, AuthService } from './auth.service';

// Same shape as ChatMessage in the backend (src/socket/events.ts).
export interface ChatMessage {
  id: string;
  text: string;
  userId: number;
  name?: string; // sender's name;
  room?: string; // missing on our own notice lines
  sentAt: string;
  notice?: boolean; // true for "Alice joined" lines, which we create ourselves
}

// Sent by the server when someone connects or disconnects.
interface Presence {
  userId: number;
  name: string;
  online: number;
}

// One entry of the room list the server sends to everyone (counts only).
export interface RoomInfo {
  name: string;
  online: number;
}

export interface RoomMember {
  userId: number;
  name: string;
}

// Sent to the others in a room when someone switches into or out of it.
interface RoomPresence {
  userId: number;
  name: string;
  room: string;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private auth = inject(AuthService);
  private socket: Socket | null = null;

  messages = signal<ChatMessage[]>([]);
  connected = signal(false);
  online = signal(0);
  error = signal('');
  room = signal('general'); // the room we are in right now
  rooms = signal<RoomInfo[]>([]); // every room and how many people are in it

  members = signal<RoomMember[]>([]); // who is in our room (the server only tells us about our own)

  connect(): void {
    if (this.socket) return;

    // `auth` is a function, so every (re)connect sends the latest token.
    this.socket = io(API_URL, {
      auth: (send) => send({ token: this.auth.token }),
    });

    this.socket.on('connect', () => {
      this.connected.set(true);
      this.error.set('');
      // The server puts every new connection in "general". After a reconnect
      // (e.g. token refresh) go back to the room we were in.
      if (this.room() !== 'general') this.joinRoom(this.room());
    });

    // The server confirms the switch. Old messages belong to the old room, so clear them.
    this.socket.on('room:changed', ({ room }: { room: string }) => {
      if (room !== this.room()) this.messages.set([]);
      this.room.set(room);
      this.error.set(''); // e.g. an old "bad room name" error
    });

    this.socket.on('disconnect', () => this.connected.set(false));

    // The server sends the room list (counts) whenever someone connects, leaves or switches.
    this.socket.on('rooms:update', (rooms: RoomInfo[]) => this.rooms.set(rooms));

    // Who is in our room. Sent only to the people in that room.
    this.socket.on('room:members', (p: { room: string; members: RoomMember[] }) => {
      if (p.room === this.room()) this.members.set(p.members);
    });

    // Every message, from anyone (us too), comes back through this event.
    this.socket.on('message:new', (message: ChatMessage) => {
      this.messages.update((list) => [...list, message]);
    });

    // Sent once after we connect: how many people are online right now.
    this.socket.on('welcome', (welcome: { online: number }) => this.online.set(welcome.online));

    // Someone else logged in or out (or closed their tab). Sent to everyone, any room.
    this.socket.on('user:joined', (p: Presence) => {
      this.online.set(p.online);
      this.notify(`${p.name} logged in`);
    });
    this.socket.on('user:left', (p: Presence) => {
      this.online.set(p.online);
      this.notify(`${p.name} logged out`);
    });

    // Someone switched into or out of our room.
    this.socket.on('room:user-joined', (p: RoomPresence) => this.notify(`${p.name} joined #${p.room}`));
    this.socket.on('room:user-left', (p: RoomPresence) => this.notify(`${p.name} left #${p.room}`));

    // The server rejected something we sent, e.g. an empty message.
    this.socket.on('chat:error', (err: { message: string }) => this.error.set(err.message));

    // Our token ran out while connected: the server closes the socket.
    this.socket.on('auth:expired', () => this.refreshAndReconnect());

    // Connecting failed: either the token is expired or the server is down.
    this.socket.on('connect_error', (err: Error & { data?: { reason?: string } }) => {
      if (err.data?.reason === 'token_expired') {
        this.refreshAndReconnect();
      } else {
        this.error.set('Cannot connect to chat server');
      }
    });
  }

  send(text: string): void {
    this.socket?.emit('message:send', { text });
  }

  // Ask the server to move us. The room only changes when 'room:changed' comes back.
  joinRoom(room: string): void {
    this.socket?.emit('room:join', { room });
  }

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.messages.set([]);
    this.connected.set(false);
    this.room.set('general');
    this.rooms.set([]);
    this.members.set([]);
  }

  // Show a gray notice line in the chat.
  private notify(text: string): void {
    const notice: ChatMessage = {
      id: crypto.randomUUID(),
      text,
      userId: 0, // not from a user
      sentAt: new Date().toISOString(),
      notice: true,
    };
    this.messages.update((list) => [...list, notice]);
  }

  // Get a new access token with the refresh token, then connect again.
  private refreshAndReconnect(): void {
    this.auth.refresh().subscribe({
      next: () => this.socket?.connect(),
      error: () => this.error.set('Session expired. Please logout and login again.'),
    });
  }
}
