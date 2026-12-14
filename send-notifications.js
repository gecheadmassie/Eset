// Daily Word — sends the reminders. Run every hour by GitHub Actions (.github/workflows/notify.yml).
// For each subscribed phone it checks the phone's local time; if it is one of the chosen
// times (9, 11, 13, 15, 18, 21) it sends a reminder. The phone builds the verse/prayer text itself.
const webpush = require('web-push');
const { WORKER_URL, ADMIN_TOKEN, VAPID_PUBLIC, VAPID_PRIVATE, CONTACT, FORCE_SLOT } = process.env;
for (const [k, v] of Object.entries({ WORKER_URL, ADMIN_TOKEN, VAPID_PUBLIC, VAPID_PRIVATE }))
  if (!v) { console.error(`Missing secret ${k}. Add it in GitHub: Settings → Secrets and variables → Actions.`); process.exit(1); }
webpush.setVapidDetails(CONTACT && CONTACT.includes(':') ? CONTACT : 'mailto:' + (CONTACT || 'admin@example.com'), VAPID_PUBLIC, VAPID_PRIVATE);

const HOURS = [9, 11, 13, 15, 18, 21];
const base = WORKER_URL.replace(/\/$/, '');
const auth = { Authorization: 'Bearer ' + ADMIN_TOKEN };
const force = FORCE_SLOT !== undefined && FORCE_SLOT !== '' ? Math.max(0, Math.min(5, +FORCE_SLOT)) : null;

async function listAll() {
  let out = [], cursor = null;
  do {
    const r = await fetch(base + '/list' + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), { headers: auth });
    if (!r.ok) throw new Error(`Could not read subscribers (HTTP ${r.status}). Check WORKER_URL and ADMIN_TOKEN.`);
    const d = await r.json(); out = out.concat(d.keys); cursor = d.cursor;
  } while (cursor);
  return out;
}
function localHour(tz, now) {
  try { return +new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', hourCycle: 'h23' }).format(now); }
  catch { return -1; }
}

(async () => {
  const now = new Date(), subs = await listAll(), dead = [];
  let sent = 0, failed = 0;
  const jobs = subs.map(({ k, m }) => async () => {
    if (!m) return;
    let slot = force ?? HOURS.indexOf(localHour(m.tz, now));
    if (slot < 0) return;
    let mode = m.s[slot];
    if (mode === '-') { if (force === null) return; mode = 'v'; }
    try {
      await webpush.sendNotification({ endpoint: m.e, keys: { p256dh: m.p, auth: m.a } },
        JSON.stringify({ s: slot, m: mode, l: m.l }), { TTL: 3600, urgency: 'normal' });
      sent++;
    } catch (e) {
      if (e.statusCode === 404 || e.statusCode === 410) dead.push(k); // phone unsubscribed or uninstalled
      else { failed++; console.log('send failed', e.statusCode || e.message); }
    }
  });
  for (let i = 0; i < jobs.length; i += 20) await Promise.all(jobs.slice(i, i + 20).map(f => f())); // 20 at a time
  if (dead.length) await fetch(base + '/del', { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify({ keys: dead }) });
  console.log(`subscribers=${subs.length} sent=${sent} failed=${failed} removed=${dead.length}${force !== null ? ' (test run, slot ' + force + ')' : ''}`);
})().catch(e => { console.error(e.message); process.exit(1); });
