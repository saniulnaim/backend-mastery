import { DatePipe } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AuthService } from './auth.service';
import { ChatMessage, ChatService } from './chat.service';

@Component({
  selector: 'app-chat',
  imports: [FormsModule, DatePipe],
  template: `
    <header>
      <span>
        Logged in as <b>{{ auth.user()?.name }}</b>
        ({{ chat.connected() ? 'online' : 'offline' }})
        · {{ chat.online() }} online
      </span>
      <button (click)="logout()">Logout</button>
    </header>

    <nav class="rooms">
      Room: <b>#{{ chat.room() }}</b>
      @for (room of chat.rooms(); track room.name) {
        <button (click)="chat.joinRoom(room.name)" [disabled]="room.name === chat.room() || !chat.connected()">
          #{{ room.name }} ({{ room.online }})
        </button>
      }
    </nav>

    <!-- Joining a room that doesn't exist yet creates it. -->
    <form class="inline" (ngSubmit)="joinByName()">
      <input name="newRoom" [(ngModel)]="newRoom" placeholder="Room name, e.g. game-night" autocomplete="off" />
      <button type="submit" [disabled]="!chat.connected()">Join / create</button>
    </form>

    <p class="members">
      In #{{ chat.room() }}:
      @for (member of chat.members(); track member.userId; let last = $last) {
        {{ member.userId === auth.user()?.id ? 'You' : member.name }}{{ last ? '' : ', ' }}
      }
    </p>

    <div class="messages">
      @for (message of chat.messages(); track message.id) {
        @if (message.notice) {
          <p class="notice">{{ message.text }} · {{ message.sentAt | date: 'HH:mm' }}</p>
        } @else {
          <p>
            <b>{{ sender(message) }}</b>
            <small>{{ message.sentAt | date: 'HH:mm' }}</small><br />
            {{ message.text }}
          </p>
        }
      } @empty {
        <p><i>No messages yet. Say hello!</i></p>
      }
    </div>

    @if (chat.error()) {
      <p class="error">{{ chat.error() }}</p>
    }

    <form class="inline" (ngSubmit)="send()">
      <input name="text" [(ngModel)]="text" placeholder="Type a message" autocomplete="off" />
      <button type="submit" [disabled]="!chat.connected()">Send</button>
    </form>
  `,
})
export class Chat implements OnInit, OnDestroy {
  protected auth = inject(AuthService);
  protected chat = inject(ChatService);
  private router = inject(Router);

  text = '';
  newRoom = '';

  ngOnInit(): void {
    this.chat.connect();
  }

  ngOnDestroy(): void {
    this.chat.disconnect();
  }

  // Our own messages show as "You", everyone else by name.
  sender(message: ChatMessage): string {
    return message.userId === this.auth.user()?.id ? 'You' : (message.name ?? `User #${message.userId}`);
  }

  send(): void {
    if (!this.text.trim()) return;
    this.chat.send(this.text);
    this.text = '';
  }

  // The server checks the name (letters, numbers, dashes) and lowercases it.
  // A bad name comes back as a chat:error, shown under the messages.
  joinByName(): void {
    if (!this.newRoom.trim()) return;
    this.chat.joinRoom(this.newRoom);
    this.newRoom = '';
  }

  logout(): void {
    this.chat.disconnect();
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
