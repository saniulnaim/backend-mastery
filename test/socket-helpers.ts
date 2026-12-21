import type { INestApplication } from '@nestjs/common';
import type { AddressInfo } from 'node:net';
import {
  io as connect,
  type ManagerOptions,
  type Socket as ClientSocket,
  type SocketOptions,
} from 'socket.io-client';
import { ChatGateway } from './../src/socket/chat.gateway.js';
import type { AppServer } from './../src/socket/types.js';
import { createTestApp } from './helpers.js';

/**
 * A real app on a random free port (0), so socket.io-client can connect to it.
 * `clients` collects every socket made with `newClient` so `disconnectAll` can close them.
 */
export async function startSocketApp() {
  const app = await createTestApp();
  await app.listen(0);
  const { port } = app.getHttpServer().address() as AddressInfo;
  const url = `http://localhost:${port}`;
  const clients: ClientSocket[] = [];

  function newClient(
    options: Partial<ManagerOptions & SocketOptions> = {},
  ): ClientSocket {
    // reconnection off: a rejected client should fail once, not keep retrying.
    const client = connect(url, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      ...options,
    });
    clients.push(client);
    return client;
  }

  return {
    app,
    url,
    io: (): AppServer => app.get(ChatGateway).io,
    newClient,
    disconnectAll(): void {
      for (const client of clients.splice(0)) client.disconnect();
    },
  };
}

export type SocketApp = Awaited<ReturnType<typeof startSocketApp>>;

export async function stopSocketApp(app: INestApplication): Promise<void> {
  await app.close();
}

export function once<T = unknown>(
  client: ClientSocket,
  event: string,
): Promise<T> {
  return new Promise((resolve) =>
    client.once(event, resolve as (...args: unknown[]) => void),
  );
}

/** Resolves true if `event` arrives within `ms`, false otherwise. */
export function arrives(
  client: ClientSocket,
  event: string,
  ms = 200,
): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms);
    client.once(event, () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
}

/** The server sees a disconnect a moment after the client does. */
export async function waitFor(check: () => boolean): Promise<void> {
  for (let i = 0; i < 50 && !check(); i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
}
