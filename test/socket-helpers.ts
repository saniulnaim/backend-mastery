import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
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
    /** A client with a valid token for `userId` (sockets require a JWT). */
    connectAs(userId = 1, role = 'CUSTOMER'): ClientSocket {
      return newClient({ auth: { token: socketToken(userId, role) } });
    },
    disconnectAll(): void {
      for (const client of clients.splice(0)) client.disconnect();
    },
  };
}

export type SocketApp = Awaited<ReturnType<typeof startSocketApp>>;

/**
 * An access token shaped like the ones /auth/login returns, with a chosen
 * lifetime in seconds and optionally a different secret.
 */
export function socketToken(
  userId: number,
  role = 'CUSTOMER',
  expiresIn = 15 * 60,
  secret = process.env['JWT_SECRET'] as string,
): string {
  return new JwtService().sign(
    { role },
    { secret, algorithm: 'HS256', subject: String(userId), expiresIn },
  );
}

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
