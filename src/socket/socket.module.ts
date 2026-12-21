import { Module } from '@nestjs/common';
import { ChatGateway } from './chat.gateway.js';

// Real-time chat over Socket.IO, on the same port as the REST API.
@Module({
  providers: [ChatGateway],
})
export class SocketModule {}
