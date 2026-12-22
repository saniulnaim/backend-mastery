import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, tap } from 'rxjs';

import { environment } from '../environments/environment';

export const API_URL = environment.apiUrl;

export interface User {
  id: number;
  name: string;
  email: string;
}

// What /auth/login and /auth/register return.
interface Session {
  user: User;
  token: string;
  refreshToken: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);

  // The logged-in user, or null. Restored from localStorage on page refresh.
  user = signal<User | null>(JSON.parse(localStorage.getItem('user') ?? 'null'));

  get token(): string | null {
    return localStorage.getItem('token');
  }

  login(email: string, password: string): Observable<Session> {
    return this.http
      .post<Session>(`${API_URL}/auth/login`, { email, password })
      .pipe(tap((session) => this.save(session)));
  }

  register(name: string, email: string, password: string): Observable<Session> {
    return this.http
      .post<Session>(`${API_URL}/auth/register`, { name, email, password })
      .pipe(tap((session) => this.save(session)));
  }

  // The access token lives 15 minutes. This gets a new one with the refresh token.
  refresh(): Observable<Session> {
    const refreshToken = localStorage.getItem('refreshToken');
    return this.http
      .post<Session>(`${API_URL}/auth/refresh`, { refreshToken })
      .pipe(tap((session) => this.save(session)));
  }

  logout(): void {
    const refreshToken = localStorage.getItem('refreshToken');
    if (refreshToken) {
      // Revoke the refresh token on the server. We don't wait for the answer.
      this.http.post(`${API_URL}/auth/logout`, { refreshToken }).subscribe({ error: () => {} });
    }
    localStorage.clear();
    this.user.set(null);
  }

  private save(session: Session): void {
    localStorage.setItem('token', session.token);
    localStorage.setItem('refreshToken', session.refreshToken);
    localStorage.setItem('user', JSON.stringify(session.user));
    this.user.set(session.user);
  }
}
