
import { createServer } from 'node:http';

import app from './app';
import { createSocketServer } from './socket/index.js';

const port = Number(process.env.PORT) || 3000;

const httpServer = createServer(app); // for http
createSocketServer(httpServer); // for websocket

httpServer.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
  console.log(`Socket.IO listening on ws://localhost:${port}/socket.io/`);
});
