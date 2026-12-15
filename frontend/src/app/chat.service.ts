import { Injectable, inject, signal } from '@angular/core';
import { Socket, io } from 'socket.io-client';

import { API_URL, AuthService } from './auth.service';

// Same shape as ChatMessage in the backend (src/socket/events.ts).
export interface ChatMessage {
  id: string;
  text: string;
  userId: number;
  sentAt: string;
  notice?: boolean; // true for "Alice joined" lines, which we create ourselves
}

// Sent by the server when someone connects or disconnects.
interface Presence {
  userId: number;
  name: string;
  online: number;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  private auth = inject(AuthService);
  private socket: Socket | null = null;

  messages = signal<ChatMessage[]>([]);
  connected = signal(false);
  online = signal(0);
  error = signal('');

  connect(): void {
    if (this.socket) return;

    // `auth` is a function, so every (re)connect sends the latest token.
    this.socket = io(API_URL, {
      auth: (send) => send({ token: this.auth.token }),
    });

    this.socket.on('connect', () => {
      this.connected.set(true);
      this.error.set('');
    });

    this.socket.on('disconnect', () => this.connected.set(false));

    // Every message, from anyone (us too), comes back through this event.
    this.socket.on('message:new', (message: ChatMessage) => {
      this.messages.update((list) => [...list, message]);
    });

    // Sent once after we connect: how many people are online right now.
    this.socket.on('welcome', (welcome: { online: number }) => this.online.set(welcome.online));

    // Someone else logged in or out (or closed their tab).
    this.socket.on('user:joined', (p: Presence) => this.notify(`${p.name} joined the chat`, p));
    this.socket.on('user:left', (p: Presence) => this.notify(`${p.name} left the chat`, p));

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

  disconnect(): void {
    this.socket?.disconnect();
    this.socket = null;
    this.messages.set([]);
    this.connected.set(false);
  }

  // Show a gray notice line in the chat and update the online count.
  private notify(text: string, presence: Presence): void {
    this.online.set(presence.online);
    const notice: ChatMessage = {
      id: crypto.randomUUID(),
      text,
      userId: presence.userId,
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
