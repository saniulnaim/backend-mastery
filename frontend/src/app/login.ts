import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { AuthService } from './auth.service';

// One page for both "Login" and "Create account". `isRegister` switches between them.
@Component({
  selector: 'app-login',
  imports: [FormsModule],
  template: `
    <h2>{{ isRegister() ? 'Create account' : 'Login' }}</h2>

    <form (ngSubmit)="submit()">
      @if (isRegister()) {
        <input name="name" [(ngModel)]="name" placeholder="Name" required />
      }
      <input name="email" type="email" [(ngModel)]="email" placeholder="Email" required />
      <input name="password" type="password" [(ngModel)]="password" placeholder="Password" required />

      @if (error()) {
        <p class="error">{{ error() }}</p>
      }

      <button type="submit" [disabled]="loading()">
        {{ isRegister() ? 'Register' : 'Login' }}
      </button>
    </form>

    <p>
      {{ isRegister() ? 'Already have an account?' : 'New here?' }}
      <a href="" (click)="$event.preventDefault(); toggle()">
        {{ isRegister() ? 'Login' : 'Create account' }}
      </a>
    </p>
  `,
})
export class Login {
  private auth = inject(AuthService);
  private router = inject(Router);

  isRegister = signal(false);
  loading = signal(false);
  error = signal('');

  name = '';
  email = '';
  password = '';

  toggle(): void {
    this.isRegister.update((value) => !value);
    this.error.set('');
  }

  submit(): void {
    this.loading.set(true);
    this.error.set('');

    const request = this.isRegister()
      ? this.auth.register(this.name, this.email, this.password)
      : this.auth.login(this.email, this.password);

    request.subscribe({
      next: () => this.router.navigate(['/chat']),
      error: (err: HttpErrorResponse) => {
        this.error.set(err.error?.message ?? 'Something went wrong');
        this.loading.set(false);
      },
    });
  }
}
