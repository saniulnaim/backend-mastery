import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from './auth.service';

// Step 1: only shows who is logged in. The real chat comes in step 2.
@Component({
  selector: 'app-chat',
  template: `
    <header>
      <span>Logged in as <b>{{ auth.user()?.name }}</b></span>
      <button (click)="logout()">Logout</button>
    </header>

    <p>Chat is coming in the next step.</p>
  `,
})
export class Chat {
  protected auth = inject(AuthService);
  private router = inject(Router);

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
