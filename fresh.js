// Online, a phone may go on showing an old version for ten minutes. This looks for a newer one and then loads the page again.
// tools/online.py puts the version into version.txt and behind every script's name (?v=…). On this computer there's none, so nothing happens.
// before: what to do just before that. It tries a version once a minute at most, so a slow server can't make it go round and round.
export async function newest(mine, file, before = () => {}) {
  const v = new URL(mine).searchParams.get('v'); if (!v) return;
  try {
    const r = await fetch(`${file}?t=${Date.now()}`, { cache: 'no-store' }), now = r.ok ? (await r.text()).trim() : '';
    const [last, at] = (sessionStorage.getItem('zone-fresh') ?? '').split(' ');
    if (!/^[0-9a-f]{8}$/.test(now) || now === v || last === now && Date.now() - at < 60000) return;
    sessionStorage.setItem('zone-fresh', `${now} ${Date.now()}`); before(); location.reload();
  } catch { /* offline: this version is fine */ }
}
