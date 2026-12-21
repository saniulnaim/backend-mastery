import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { User } from '../users/entities/user.entity.js';
import { ChatGateway } from './chat.gateway.js';
import { RoomsService } from './rooms.service.js';
import { SocketAuthService } from './socket-auth.service.js';
import { WsJwtGuard } from './ws-jwt.guard.js';

// Real-time chat over Socket.IO, on the same port as the REST API.
@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([User])],
  providers: [ChatGateway, SocketAuthService, WsJwtGuard, RoomsService],
})
export class SocketModule {}
