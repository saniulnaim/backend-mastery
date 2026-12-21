import type { AppServer } from './types.js';

// One user can have several sockets (two tabs, phone + laptop). Presence notices
// ("Alice joined", "Alice left") are about USERS, so we only send them when a
// user's first socket arrives or their last socket goes.

// How many sockets this user has right now, optionally only those in `room`.
export function userSocketCount(
  io: AppServer,
  userId: number,
  room?: string,
): number {
  let count = 0;
  for (const s of io.of('/').sockets.values()) {
    if (
      s.data.user.id === userId &&
      (room === undefined || s.data.room === room)
    )
      count++;
  }
  return count;
}

// How many different users are connected (two tabs of one user count once).
export function onlineUsers(io: AppServer): number {
  const ids = new Set<number>();
  for (const s of io.of('/').sockets.values()) ids.add(s.data.user.id);
  return ids.size;
}
