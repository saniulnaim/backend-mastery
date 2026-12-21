import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';

import { AuthService } from './auth.service';
import { Chat } from './chat';
import { Login } from './login';

// Only logged-in users can open /chat. Others are sent to /login.
const loggedIn = () => inject(AuthService).user() !== null || inject(Router).parseUrl('/login');

export const routes: Routes = [
  { path: 'login', component: Login },
  { path: 'chat', component: Chat, canActivate: [loggedIn] },
  { path: '**', redirectTo: 'chat' },
];
