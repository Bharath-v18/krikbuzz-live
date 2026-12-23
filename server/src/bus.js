// Pub/sub, rate limiting and the "who runs the simulator" lock.
// In memory for one instance; Redis when REDIS_URL is set so that instances share all three.
import { randomUUID } from 'node:crypto';

export async function createBus(redisUrl) {
  if (!redisUrl) return memoryBus();
  const { default: Redis } = await import('ioredis');
  const pub = new Redis(redisUrl);
  const sub = new Redis(redisUrl);
  for (const c of [pub, sub]) c.on('error', (e) => console.error('redis:', e.message));
  const handlers = [];
  sub.on('message', (_c, raw) => handlers.forEach((h) => h(JSON.parse(raw))));
  await sub.subscribe('krikbuzz');
  const id = randomUUID();
  return {
    distributed: true,
    publish: (event) => pub.publish('krikbuzz', JSON.stringify(event)),
    subscribe: (handler) => handlers.push(handler),
    // Take the lock if free, or extend it if we already own it (atomic in Lua).
    async isLeader(ttlMs) {
      const ok = await pub.eval(
        `if redis.call('get',KEYS[1]) == ARGV[1] then redis.call('pexpire',KEYS[1],ARGV[2]) return 1
         elseif redis.call('set',KEYS[1],ARGV[1],'NX','PX',ARGV[2]) then return 1 else return 0 end`,
        1, 'krikbuzz:leader', id, ttlMs);
      return ok === 1;
    },
    // Sliding window: true if this action is allowed.
    async allow(key, limit, windowMs) {
      const ok = await pub.eval(
        `redis.call('zremrangebyscore',KEYS[1],0,ARGV[1]-ARGV[2])
         if redis.call('zcard',KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
         redis.call('zadd',KEYS[1],ARGV[1],ARGV[4]) redis.call('pexpire',KEYS[1],ARGV[2]) return 1`,
        1, `krikbuzz:rate:${key}`, Date.now(), windowMs, limit, randomUUID());
      return ok === 1;
    },
    async close() {
      await pub.eval(`if redis.call('get',KEYS[1]) == ARGV[1] then redis.call('del',KEYS[1]) end return 1`, 1, 'krikbuzz:leader', id);
      pub.disconnect(); sub.disconnect();
    },
  };
}

export function memoryBus() {
  const handlers = [];
  const hits = new Map();
  return {
    distributed: false,
    async publish(event) { handlers.forEach((h) => h(event)); },
    subscribe: (handler) => handlers.push(handler),
    async isLeader() { return true; },
    async allow(key, limit, windowMs, now = Date.now()) {
      const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
      const ok = recent.length < limit;
      if (ok) recent.push(now);
      hits.set(key, recent);
      return ok;
    },
    async close() {},
  };
}
