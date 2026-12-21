import { getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { onlineCount } from './../src/socket/chat.gateway.js';
import { User } from './../src/users/entities/user.entity.js';
import {
  arrives,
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

  it('tells the others when a user joins and when they leave', async () => {
    const a = s.connectAs(1);
    await once(a, 'welcome');

    const joined = once<{ userId: number; name: string; online: number }>(
      a,
      'user:joined',
    );
    const b = s.connectAs(2);
    expect(await joined).toMatchObject({ userId: 2, online: 2 });
    expect(typeof (await joined).name).toBe('string');

    const left = once<{ userId: number; online: number }>(a, 'user:left');
    b.disconnect();
    expect(await left).toMatchObject({ userId: 2, online: 1 });
  });

  it('a second tab of the same user sends no joined/left notice and counts once', async () => {
    const a = s.connectAs(1);
    await once(a, 'welcome');
    const b = s.connectAs(2);
    await once(b, 'welcome');

    // Second tab of user 2: no "joined", and still 2 users online.
    const joinedAgain = arrives(a, 'user:joined');
    const bSecondTab = s.connectAs(2);
    const welcome = await once<Welcome>(bSecondTab, 'welcome');
    expect(await joinedAgain).toBe(false);
    expect(welcome.online).toBe(2);

    // Closing one of the two tabs: user 2 is still online, so no "left".
    const leftEarly = arrives(a, 'user:left');
    b.disconnect();
    expect(await leftEarly).toBe(false);

    // Closing the last tab: now they left.
    const left = once<{ userId: number; online: number }>(a, 'user:left');
    bSecondTab.disconnect();
    expect(await left).toMatchObject({ userId: 2, online: 1 });
  });

  it('uses the name from the database in presence notices', async () => {
    // An id no saved user will have, so Alice's socket is not a "second tab".
    const a = s.connectAs(9999);
    await once(a, 'welcome');

    const users = s.app.get<Repository<User>>(getRepositoryToken(User));
    const alice = await users.save(
      users.create({ email: 'alice@example.com', name: 'Alice' }),
    );

    const joined = once<{ name: string }>(a, 'user:joined');
    s.connectAs(alice.id);
    expect((await joined).name).toBe('Alice');
  });

  it('keeps serving plain HTTP on the same port', async () => {
    const res = await fetch(`${s.url}/`);
    expect(res.status).toBe(200);
  });
});
