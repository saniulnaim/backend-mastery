import type { Socket as ClientSocket } from 'socket.io-client';
import {
  arrives,
  once,
  socketToken,
  startSocketApp,
  stopSocketApp,
  type SocketApp,
} from './socket-helpers.js';

type ConnectError = Error & { data?: { reason: string } };

let s: SocketApp;

beforeAll(async () => {
  s = await startSocketApp();
});

afterEach(() => s.disconnectAll());

afterAll(() => stopSocketApp(s.app));

function connectError(client: ClientSocket): Promise<ConnectError> {
  return once<ConnectError>(client, 'connect_error');
}

describe('socket JWT authentication', () => {
  it('rejects a connection without a token', async () => {
    const err = await connectError(s.newClient());

    expect(err.message).toBe('Unauthorized');
    expect(err.data?.reason).toBe('missing_token');
  });

  it('rejects a token signed with the wrong secret', async () => {
    const forged = socketToken(1, 'ADMIN', 60, 'not-the-secret');
    const err = await connectError(s.newClient({ auth: { token: forged } }));

    expect(err.data?.reason).toBe('invalid_token');
  });

  it('rejects an expired token with its own reason', async () => {
    const err = await connectError(
      s.newClient({ auth: { token: socketToken(7, 'CUSTOMER', -10) } }),
    );

    expect(err.data?.reason).toBe('token_expired');
  });

  it('accepts a token in auth and exposes the user on welcome', async () => {
    const welcome = await once<{ user: { id: number; role: string } }>(
      s.connectAs(42, 'ADMIN'),
      'welcome',
    );

    expect(welcome.user).toEqual({ id: 42, role: 'ADMIN' });
  });

  it('accepts a token in the Authorization header', async () => {
    const token = socketToken(5);
    const welcome = await once<{ user: { id: number } }>(
      s.newClient({ extraHeaders: { Authorization: `Bearer ${token}` } }),
      'welcome',
    );

    expect(welcome.user.id).toBe(5);
  });

  it('disconnects the socket when its token expires', async () => {
    // 2s, not 1s: exp is rounded down to whole seconds, so "1s" can mean a few ms
    // and the token would expire before the delayed welcome event arrives.
    const client = s.newClient({
      auth: { token: socketToken(7, 'CUSTOMER', 2) },
    });
    await once(client, 'welcome');

    const expired = once(client, 'auth:expired');
    const reason = once<string>(client, 'disconnect');

    await expired;
    expect(await reason).toBe('io server disconnect');
  }, 5000);
});

// The middleware checks the token once, on connect. WsJwtGuard checks it again
// before every @SubscribeMessage handler. To test the guard alone, these tests
// connect with a good token and then swap the server's copy of the handshake
// token, as if it had gone bad after connecting.
describe('WsJwtGuard on message handlers', () => {
  async function connectedClient(userId: number): Promise<ClientSocket> {
    const client = s.connectAs(userId);
    await once(client, 'welcome');
    return client;
  }

  function setServerToken(client: ClientSocket, token: string): void {
    const serverSocket = s
      .io()
      .of('/')
      .sockets.get(client.id as string);
    if (!serverSocket) throw new Error('server socket not found');
    serverSocket.handshake.auth['token'] = token;
  }

  it('lets messages through while the token is valid', async () => {
    const alice = await connectedClient(1);

    const message = once<{ text: string }>(alice, 'message:new');
    alice.emit('message:send', { text: 'hi' });

    expect((await message).text).toBe('hi');
  });

  it('blocks a message with a bad token and disconnects the socket', async () => {
    const alice = await connectedClient(1);
    const bob = await connectedClient(2);
    setServerToken(alice, socketToken(1, 'CUSTOMER', 60, 'not-the-secret'));

    const bobGotMessage = arrives(bob, 'message:new', 200);
    const reason = once<string>(alice, 'disconnect');
    alice.emit('message:send', { text: 'should not arrive' });

    expect(await reason).toBe('io server disconnect');
    expect(await bobGotMessage).toBe(false); // the handler never ran
  });

  it('sends auth:expired when the token expired, on any handler', async () => {
    const alice = await connectedClient(1);
    setServerToken(alice, socketToken(1, 'CUSTOMER', -10));

    const expired = once(alice, 'auth:expired');
    const reason = once<string>(alice, 'disconnect');
    alice.emit('room:join', { room: 'tech' });

    await expired;
    expect(await reason).toBe('io server disconnect');
  });
});
