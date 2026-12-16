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
      @for (room of rooms; track room) {
        <button (click)="chat.joinRoom(room)" [disabled]="room === chat.room() || !chat.connected()">
          #{{ room }}
        </button>
      }
    </nav>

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

    <form class="send" (ngSubmit)="send()">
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

  // Fixed for now. Later the server will send the list of rooms.
  rooms = ['general', 'tech', 'random'];

  ngOnInit(): void {
    this.chat.connect();
  }

  ngOnDestroy(): void {
    this.chat.disconnect();
  }

  // The server only sends userId, so other people show as "User #5".
  sender(message: ChatMessage): string {
    return message.userId === this.auth.user()?.id ? 'You' : `User #${message.userId}`;
  }

  send(): void {
    if (!this.text.trim()) return;
    this.chat.send(this.text);
    this.text = '';
  }

  logout(): void {
    this.chat.disconnect();
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
