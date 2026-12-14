
import { createServer } from 'node:http';

import app from './app';
import { createSocketServer } from './socket/index.js';

const port = Number(process.env.PORT) || 3000;

// One http.Server shared by Express (HTTP) and Socket.IO (WebSocket).
const httpServer = createServer(app);
createSocketServer(httpServer);

httpServer.listen(port, () => {
  console.log(`Server running at http://localhost:${port}`);
  console.log(`Socket.IO listening on ws://localhost:${port}/socket.io/`);
});
