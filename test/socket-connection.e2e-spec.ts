import { onlineCount } from './../src/socket/chat.gateway.js';
import {
  once,
  startSocketApp,
  stopSocketApp,
  waitFor,
  type SocketApp,
} from './socket-helpers.js';

type Welcome = { socketId: string; online: number; connectedAt: string };

let s: SocketApp;

beforeAll(async () => {
  s = await startSocketApp();
});

afterEach(() => s.disconnectAll());

afterAll(() => stopSocketApp(s.app));

describe('socket connection lifecycle', () => {
  it('connects and receives a welcome event with its socket id', async () => {
    const client = s.connectAs();
    const welcome = await once<Welcome>(client, 'welcome');

    expect(client.connected).toBe(true);
    expect(welcome.socketId).toBe(client.id);
    expect(welcome.online).toBe(1);
  });

  it('counts online sockets and updates the count after a disconnect', async () => {
    const a = s.connectAs(1);
    await once(a, 'welcome');
    const b = s.connectAs(2);
    const welcomeB = await once<Welcome>(b, 'welcome');

    expect(welcomeB.online).toBe(2);

    a.disconnect();
    await waitFor(() => onlineCount(s.io()) === 1);
    expect(onlineCount(s.io())).toBe(1);
  });

  it('lets the server close the connection when the client sends "leave"', async () => {
    const client = s.connectAs();
    await once(client, 'welcome');

    const reason = once<string>(client, 'disconnect');
    client.emit('leave');

    expect(await reason).toBe('io server disconnect');
    expect(client.connected).toBe(false);
  });

  it('keeps serving plain HTTP on the same port', async () => {
    const res = await fetch(`${s.url}/`);
    expect(res.status).toBe(200);
  });
});
