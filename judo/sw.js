/* 柔道の入口（ホーム画面のアプリ「柔道」）の通知（12/17 本人：通知を押したら入口の最初で止まらず、その中身へ直接開く）
   ・届くのは2つ（どちらも同じ鍵＝柔道日誌の通知の鍵。登録は jr_push の device「柔道の入口…」）
     ① 練習のあと（本部が送る。url は柔道日誌の ?date=…&tab=reflect）→ 入口の「きょう」のその日の「練習のあと」
     ② 選手が書いた・質問した（柔道ノートの push 関数が送る。url は入口の ?tab=ath&go=…）→ 入口の「選手」のその記録・質問
   ・画面の控えは持たない（いつも新しい画面を読む） */
'use strict';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
const HOME = new URL('./', self.registration.scope).href;   // …/my-schedule/judo/
function target(d) {
  const raw = String((d && d.url) || '');
  if (raw) try {
    const u = new URL(raw, HOME);
    if (u.href.startsWith(HOME)) return u.href;                                   // もう入口の住所
    if (/\/journal\//.test(u.pathname)) {                                         // 柔道日誌の住所 → 入口の「練習のあと」
      const day = u.searchParams.get('date');
      return HOME + '?' + (/^\d{4}-\d{2}-\d{2}$/.test(day || '') ? 'date=' + day + '&' : '') + 'tab=today&go=after';
    }
  } catch {}
  const tag = String((d && d.tag) || ''); let m;                                  // 住所がなければ印（tag）で
  if ((m = tag.match(/^entry-([0-9a-f-]{36})-(\d{4}-\d{2}-\d{2})$/))) return HOME + '?tab=ath&go=' + encodeURIComponent('e:' + m[1] + ':' + m[2]);
  if ((m = tag.match(/^q-(.+)$/))) return HOME + '?tab=ath&go=' + encodeURIComponent('q:' + m[1]);
  if (/journal|practice|reflect/.test(tag)) return HOME + '?tab=today&go=after';
  return HOME + '?tab=ath';
}
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '柔道', {
    body: d.body || '', tag: d.tag || 'judo', icon: 'icon-192.png', badge: 'icon-192.png', data: { url: target(d) },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || HOME;
  e.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = new URL('../', HOME).href;                                         // アプリの中（入口・日誌・予定）を開いていれば、その窓で移る
    const mine = list.find((c) => c.url.startsWith(HOME)) || list.find((c) => c.url.startsWith(app));
    if (mine) { try { await mine.focus(); } catch {} try { return await mine.navigate(url); } catch { mine.postMessage({ type: 'jr-open', url }); return; } }
    return self.clients.openWindow(url);
  })());
});
