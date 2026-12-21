import type { Socket as ClientSocket } from 'socket.io-client';
import type { ChatMessage } from './../src/socket/events.js';
import {
  arrives,
  once,
  startSocketApp,
  stopSocketApp,
  type SocketApp,
} from './socket-helpers.js';

let s: SocketApp;

beforeAll(async () => {
  s = await startSocketApp();
});

afterEach(() => s.disconnectAll());

afterAll(() => stopSocketApp(s.app));

// Connected and welcomed, so its handlers are registered on the server.
async function newClient(userId: number): Promise<ClientSocket> {
  const client = s.connectAs(userId);
  await once(client, 'welcome');
  return client;
}

describe('socket events', () => {
  it('io.to(room).emit: a message reaches everyone in the room, sender included', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const toAlice = once<ChatMessage>(alice, 'message:new');
    const toBob = once<ChatMessage>(bob, 'message:new');
    alice.emit('message:send', { text: '  hello  ' });

    const [a, b] = await Promise.all([toAlice, toBob]);
    expect(a).toEqual(b);
    expect(a.text).toBe('hello'); // trimmed by validation
    expect(a.userId).toBe(1); // from the JWT, not from the client
    expect(a.room).toBe('general'); // everyone starts in the default room
    expect(a.name).toEqual(expect.any(String)); // sender's name, loaded at handshake
    expect(a.id).toEqual(expect.any(String));
  });

  it('socket.to(room).emit: typing reaches others in the room but not the sender', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const toBob = once(bob, 'typing');
    const echoedToAlice = arrives(alice, 'typing', 150);
    alice.emit('typing', { isTyping: true });

    expect(await toBob).toEqual({ userId: 1, isTyping: true });
    expect(await echoedToAlice).toBe(false);
  });

  it('socket.emit: an invalid payload returns chat:error to the sender only', async () => {
    const alice = await newClient(1);
    const bob = await newClient(2);

    const error = once(alice, 'chat:error');
    const bobGotMessage = arrives(bob, 'message:new', 150);
    alice.emit('message:send', { text: '   ' });

    expect(await error).toEqual({
      event: 'message:send',
      message: 'Message cannot be empty',
    });
    expect(await bobGotMessage).toBe(false);
  });

  it('rejects payloads that break the contract at runtime', async () => {
    const alice = await newClient(1);

    // A real client is not bound by our TypeScript types.
    const error = once<{ event: string }>(alice, 'chat:error');
    alice.emit('typing', { isTyping: 'yes' });

    expect((await error).event).toBe('typing');
  });
});
