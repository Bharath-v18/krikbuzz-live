import * as webpush from 'web-push';
import { httpError } from './auth.js';

// Only real browser push services, so a subscription cannot make the server call arbitrary hosts.
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;

export async function createPush(db) {
  // Keys are generated once and kept in the database, so there is nothing to configure.
  let [row] = await db.query("SELECT value FROM settings WHERE key='vapid'");
  if (!row) {
    await db.query("INSERT INTO settings (key, value) VALUES ('vapid',$1) ON CONFLICT DO NOTHING", [JSON.stringify(webpush.generateVAPIDKeys())]);
    [row] = await db.query("SELECT value FROM settings WHERE key='vapid'");
  }
  const keys = JSON.parse(row.value);
  webpush.setVapidDetails('mailto:admin@krikbuzz.example', keys.publicKey, keys.privateKey);
  return {
    publicKey: keys.publicKey,
    async subscribe(userId, sub) {
      let url;
      try { url = new URL(sub?.endpoint); } catch { throw httpError(400, 'Invalid subscription'); }
      if (url.protocol !== 'https:' || !PUSH_HOSTS.test(url.hostname) || !sub.keys?.p256dh || !sub.keys?.auth) throw httpError(400, 'Invalid subscription');
      await db.query(
        'INSERT INTO push_subs (endpoint, user_id, sub) VALUES ($1,$2,$3) ON CONFLICT (endpoint) DO UPDATE SET user_id=$2, sub=$3',
        [sub.endpoint, userId, JSON.stringify(sub)]);
    },
    async wicket(ball) {
      const subs = await db.query('SELECT endpoint, sub FROM push_subs');
      const payload = JSON.stringify({ title: `WICKET! ${ball.battingTeam} ${ball.score.runs}/${ball.score.wickets}`, body: `${ball.wicket.player} ${ball.wicket.kind}, ${ball.score.overs} overs` });
      await Promise.allSettled(subs.map((s) => webpush.sendNotification(s.sub, payload, { TTL: 60, timeout: 5000 }).catch(async (e) => {
        if (e.statusCode === 404 || e.statusCode === 410) await db.query('DELETE FROM push_subs WHERE endpoint=$1', [s.endpoint]);
      })));
    },
  };
}
