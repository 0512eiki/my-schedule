/* =========================================================
   ↶ 元に戻す・↷ やり直す（12/17 本人 A：柔道アプリの全部の操作で、まちがえた操作を取り消す・やり直す）
   ・画面の戻る・進むではなく「操作」の取り消し。ボタンはどの画面でも同じ場所（iPad＝左のタブの下／iPhone＝右下）。Mac は ⌘Z／⇧⌘Z
   ・押したすぐあとに「◯◯しました［元に戻す］」が出る
   ・しくみ：保存する所を1か所で見張り、「直す前の形」と「直したあとの形」を覚えておく
     ① 入口・柔道日誌：日誌の API（JR.fetch）の PUT／DELETE／PATCH（メニュー・ピース・セット・振り返り・試合の反省・クラス・重点・ページ）
        消したものも、前の形で入れ直して戻す。続けて打つ・直す（4秒以内・同じ物）は1回にまとめる
     ② 柔道ノート：コーチだけの物（コーチメモ coach_memos・試合のメモ coach_notes）だけ戻せる
        選手に届く物（返事・見たよ・質問の返事 = feedback・messages）は取り消せない → 送ったあと「取り消せません」と出す。送る前の確かめは柔道ノートのまま
     ③ 入口だけの物：並べたメニュー（端末）・年間の地図の色・⚠ の目安
   ・戻す前に、日誌の「送信待ち」が空になるのを待つ（あとから古い中身で上書きされないように）。戻したら、その画面を読み直す
   ========================================================= */
'use strict';
const JU = (() => {
  const done = [], redone = [], MAX = 60, MERGE_MS = 4000;
  let busy = false, nextLabel = '';
  const cl = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /* ---------- ボタン（どの画面でも同じ場所） ---------- */
  const bar = document.createElement('div');
  bar.className = 'ubar'; bar.id = 'ubar';
  bar.innerHTML = '<button type="button" id="uUndo" title="元に戻す（⌘Z）" aria-label="元に戻す">↶<span>戻す</span></button><button type="button" id="uRedo" title="やり直す（⇧⌘Z）" aria-label="やり直す">↷<span>やり直す</span></button>';
  const st = document.createElement('style');
  st.textContent = `.ubar{position:fixed;z-index:56;display:flex;gap:6px;right:10px;bottom:calc(var(--tabh) + env(safe-area-inset-bottom) + 10px);background:rgba(13,13,18,.88);border-radius:999px;padding:5px;box-shadow:0 4px 14px rgba(13,13,18,.25)}
.ubar button{border:0;border-radius:999px;background:transparent;color:#fff;font-weight:900;font-size:20px;line-height:1;width:44px;height:40px;display:grid;place-items:center}
.ubar button span{display:none}
.ubar button:disabled{opacity:.3}
.ubar.typing{display:none}
@media (min-width:900px){.ubar{left:10px;right:auto;bottom:calc(env(safe-area-inset-bottom) + 70px);width:84px;flex-direction:column;border-radius:16px;background:rgba(13,13,18,.9)}
  .ubar button{width:74px;height:auto;padding:8px 0;border-radius:12px;display:grid;gap:2px;font-size:20px}.ubar button span{display:block;font-size:11.5px}}`;
  document.head.append(st); document.body.append(bar);
  const draw = () => { bar.querySelector('#uUndo').disabled = busy || !done.length; bar.querySelector('#uRedo').disabled = busy || !redone.length; };
  bar.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) go(b.id === 'uUndo' ? -1 : 1); });
  // 文字を打っている間は隠す（キーボードの近くに出さない）
  const typing = (on) => bar.classList.toggle('typing', !!on);
  const isText = (el) => !!el && (/^(TEXTAREA|SELECT)$/.test(el.tagName) || (el.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|color|file)$/.test(el.type)) || el.isContentEditable);
  function watchDoc(doc) {
    doc.addEventListener('focusin', (e) => typing(isText(e.target)));
    doc.addEventListener('focusout', () => setTimeout(() => typing(isText(document.activeElement) || [...document.querySelectorAll('iframe')].some((f) => { try { return isText(f.contentDocument.activeElement); } catch { return false; } })), 50));
    doc.addEventListener('keydown', (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k !== 'z' && k !== 'y') return;
      if (isText(e.target)) return;                                   // 文字の欄の中は、ふつうの文字の取り消し
      e.preventDefault(); go(k === 'y' || e.shiftKey ? 1 : -1);
    }, true);
  }
  watchDoc(document);

  /* ---------- 記録 ---------- */
  function rec(step) {
    const top = done[done.length - 1], now = Date.now();
    if (top && step.key && top.key === step.key && !step.single && now - top.at < MERGE_MS) { top.redo = step.redo; top.at = now; top.label = step.label; }
    else { done.push({ ...step, at: now }); if (done.length > MAX) done.shift(); }
    redone.length = 0; draw();
    if (!step.quiet && typeof undoBar === 'function') undoBar(step.label, () => go(-1));
  }
  const label = (s) => { nextLabel = s || ''; };
  const takeLabel = () => { const s = nextLabel; nextLabel = ''; return s; };

  async function go(dir) {
    if (busy) return;
    const from = dir < 0 ? done : redone, to = dir < 0 ? redone : done, s = from.pop();
    if (!s) { toast(dir < 0 ? '戻せる操作はありません' : 'やり直せる操作はありません'); return; }
    busy = true; draw();
    try {
      if (s.app === 'jr') await jrSettled();
      await (dir < 0 ? s.undo() : s.redo());
      to.push(s); s.at = 0;
      toast((dir < 0 ? '↶ 戻しました：' : '↷ やり直しました：') + s.label);
      await refresh(s.app);
    } catch { from.push(s); toast('できませんでした（電波を確認して、もう一度）'); }
    busy = false; draw();
  }

  /* ---------- 戻したあと、画面を読み直す ---------- */
  const frameOf = (k) => document.querySelector('#f-' + k + ' iframe');
  async function jrSettled() {                                       // 日誌の「送信待ち」が空になるまで待つ（最大8秒）
    const w = frameOf('jr')?.contentWindow; await new Promise((r) => setTimeout(r, 700));
    for (let i = 0; i < 32; i++) { try { if (!w || !w.Outbox || !w.Outbox.count()) return; } catch { return; } await new Promise((r) => setTimeout(r, 250)); }
  }
  function reloadFrame(k) {
    const fr = frameOf(k); if (!fr) return;
    try { fr.contentWindow.location.reload(); } catch { fr.src = fr.src; }
  }
  async function refresh(app) {
    try { PZ.at = 0; PEND = null; LOAD = null; MS.at = 0; } catch {}
    if (app === 'note') { reloadFrame('note'); return; }
    if (app === 'jr' || app === 'entrance') { if (frameOf('jr') && (app === 'jr' || app === 'entrance')) reloadFrame('jr'); }
    if (UI.tab === 'today') renderToday();
    if (UI.tab === 'make' && UI.makeView !== 'jr') renderMake();
    if (UI.tab === 'ath' && UI.athView !== 'note') renderAth();
    if (UI.tab === 'look' && UI.look === 'year') renderYear();
  }

  /* ---------- ① 日誌の API を見張る（入口の JR と、中で開いた日誌の JR） ---------- */
  const KIND = { menus: 'メニュー', templates: 'ピース・セット', reflections: '練習のあと（振り返り）', reviews: '試合の反省', classes: 'クラス', focus: '今月の重点', pages: '日誌のページ' };
  function wrapJR(win, app) {
    const J = win.JR; if (!J || J.__undo) return; J.__undo = true;
    const orig = J.fetch.bind(J), cache = new Map();
    const fresh = async (kind, id) => {                               // 今の形を読む（読めなければ undefined＝記録しない）
      try {
        if (kind === 'pages' || kind === 'reviews') { const r = await orig(`api/${kind}/${id}`); return r.status === 404 ? null : r.ok ? await r.json() : undefined; }
        const d = /^\d{4}-\d{2}-\d{2}/.exec(id)?.[0];
        const r = await orig(`api/${kind}` + ((kind === 'menus' || kind === 'reflections') && d ? '?date=' + d : '')); if (!r.ok) return undefined;
        return (await r.json()).find((x) => x.id === id) || null;
      } catch { return undefined; }
    };
    J.fetch = async (url, opts = {}) => {
      const u = new URL(url, 'http://jr.local/'), method = String(opts.method || 'GET').toUpperCase();
      const m = u.pathname.match(/^\/api\/(menus|templates|reflections|reviews|classes|focus|pages)\/([0-9A-Za-z-]+)$/);
      if (!m || method === 'GET' || win.__undoing) {
        const r = await orig(url, opts);
        if (m && method === 'GET' && m[1] === 'pages' && r.ok) r.clone().json().then((j) => cache.set('pages|' + m[2], cl(j))).catch(() => {});
        return r;
      }
      const kind = m[1], id = m[2], key = kind + '|' + id;
      const before = kind === 'pages' && cache.has(key) ? cl(cache.get(key)) : await fresh(kind, id);
      const r = await orig(url, opts);
      if (!r.ok || before === undefined) return r;
      let body = {}; try { body = opts.body ? JSON.parse(opts.body) : {}; } catch {}
      let after;
      if (method === 'DELETE') after = null;
      else if (kind === 'pages') {
        const j = await r.clone().json().catch(() => ({})), b0 = before || { date: id, title: '', bg: 'lined', ink: [], text: '' };
        after = { ...b0, ...Object.fromEntries(['title', 'bg', 'ink', 'read'].filter((f) => f in body).map((f) => [f, body[f]])), text: j.text ?? body.text ?? b0.text ?? '' };
      } else after = { ...body, id };
      if (after) cache.set(key, cl(after)); else cache.delete(key);
      const strip = (x) => x && Object.fromEntries(Object.entries(x).filter(([k]) => !/^(updated_at|updatedAt|createdAt)$/.test(k)));
      if (same(strip(before), strip(after))) return r;
      const put = async (row) => {
        win.__undoing = true;
        try {
          let res;
          if (kind === 'pages') res = await orig('api/pages/' + id, { method: 'PATCH', body: JSON.stringify({ title: row?.title || '', bg: row?.bg || 'lined', ink: row?.ink || [], text: row?.text || '' }) });
          else if (row == null) { res = await orig(`api/${kind}/${id}`, { method: 'DELETE' }); if (res.status === 404) res = { ok: true }; }
          else res = await orig(`api/${kind}/${id}`, { method: 'PUT', body: JSON.stringify(row) });
          if (!res.ok) throw new Error('undo');
          if (row) cache.set(key, cl(row)); else cache.delete(key);
        } finally { win.__undoing = false; }
      };
      const verb = method === 'DELETE' ? 'を消しました' : before == null ? 'を作りました' : 'を直しました';
      // まとめるのは、文字を打っている間の保存だけ（ボタンを押した操作は1回ずつ）
      const typingNow = isText(win.document.activeElement);
      rec({ app, key: app + '|' + key, label: (app === 'entrance' && takeLabel()) || KIND[kind] + verb, undo: () => put(before), redo: () => put(after), single: !typingNow || method === 'DELETE' || before == null });
      return r;
    };
  }

  /* ---------- ② 柔道ノート（コーチだけの物だけ戻す。選手に届く物は「取り消せません」） ---------- */
  const KN_UNDO = { coach_memos: ['id', 'コーチメモ'], coach_notes: ['event_id', '試合のメモ'] };
  function wrapKN(win) {
    if (!win || win.__undoKN) return; win.__undoKN = true;
    const of = win.fetch.bind(win);
    win.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input.url, method = String(init.method || (typeof input !== 'string' && input.method) || 'GET').toUpperCase();
      const m = /\/rest\/v1\/([a-z_]+)(\?[^#]*)?$/.exec(url);
      if (!m || method === 'GET' || win.__undoing) return of(input, init);
      const T = m[1];
      if (T === 'feedback' || T === 'messages') {                       // 選手に届く（取り消せない）
        const r = await of(input, init);
        if (r.ok) toast(T === 'messages' ? '✉️ 返事は選手に届きました（取り消せません）' : '✉️ 選手に届きました（取り消せません）');
        return r;
      }
      if (!KN_UNDO[T]) return of(input, init);
      const [pk, name] = KN_UNDO[T], base = url.split('?')[0];
      const h = new Headers(init.headers || (typeof input !== 'string' ? input.headers : undefined));
      const rh = () => { const x = new Headers(h); x.delete('Prefer'); x.delete('Content-Type'); return x; };
      const wh = (prefer) => { const x = new Headers(h); x.set('Content-Type', 'application/json'); x.set('Prefer', prefer); return x; };
      const getRows = async (q) => { const r = await of(base + '?' + q, { headers: rh() }); if (!r.ok) throw new Error('get'); return r.json(); };
      const qOf = (u) => { const x = new URL(u); x.searchParams.delete('select'); x.searchParams.delete('columns'); x.searchParams.delete('on_conflict'); x.searchParams.set('select', '*'); return x.searchParams.toString(); };
      const inList = (rows) => `${pk}=in.(${rows.map((r) => `"${String(r[pk]).replace(/"/g, '')}"`).join(',')})`;
      let body = null; try { body = init.body ? JSON.parse(init.body) : null; } catch {}
      const upsert = method === 'POST' && /merge-duplicates/.test(h.get('Prefer') || '');
      let before = [];
      try {
        if (method === 'PATCH' || method === 'DELETE') before = await getRows(qOf(url));
        else if (upsert) { const rows = (Array.isArray(body) ? body : [body]).filter((r) => r && r[pk]); before = rows.length ? await getRows(inList(rows) + '&select=*') : []; }
      } catch { return of(input, init); }                               // 前の形が読めない時は、記録せずにそのまま
      const r = await of(input, init);
      if (!r.ok) return r;
      let after = [];
      try {
        const j = await r.clone().json().catch(() => null);
        if (method === 'DELETE') after = [];
        else if (Array.isArray(j) && j.length) after = j;
        else if (j && typeof j === 'object' && j[pk]) after = [j];
        else if (method === 'PATCH') after = before.length ? await getRows(inList(before) + '&select=*') : [];
        else after = (Array.isArray(body) ? body : [body]).filter(Boolean);
      } catch { return r; }
      const put = async (rows, other) => {                              // rows の形にもどす（other＝今ある行）
        win.__undoing = true;
        try {
          const gone = other.filter((o) => !rows.some((x) => String(x[pk]) === String(o[pk])));
          if (gone.length) { const d = await of(base + '?' + inList(gone), { method: 'DELETE', headers: wh('return=minimal') }); if (!d.ok) throw new Error('del'); }
          if (rows.length) { const p = await of(base + '?on_conflict=' + pk, { method: 'POST', headers: wh('resolution=merge-duplicates,return=minimal'), body: JSON.stringify(rows) }); if (!p.ok) throw new Error('put'); }
        } finally { win.__undoing = false; }
      };
      const verb = method === 'DELETE' ? 'を消しました' : !before.length ? 'を足しました' : 'を直しました';
      rec({ app: 'note', key: 'note|' + T + '|' + after.concat(before).map((x) => x[pk]).join(','), label: name + verb, undo: () => put(before, after), redo: () => put(after, before), single: method !== 'PATCH' });
      return r;
    };
  }

  /* ---------- ③ 入口だけの物（並べたメニュー・年間の地図の色・⚠ の目安） ---------- */
  function local(label, key, get, set, fn, single = true) {
    const before = cl(get()); fn(); const after = cl(get());
    if (same(before, after)) return;
    rec({ app: 'local', key, label, undo: async () => set(cl(before)), redo: async () => set(cl(after)), single });
  }

  // 中で開いた日誌・柔道ノートを読みこむたびに見張りをつける
  function hookFrame(k, fr) {
    const tryHook = () => { try { const w = fr.contentWindow; watchDoc(fr.contentDocument); if (k === 'jr') { const t = setInterval(() => { if (w.JR) { clearInterval(t); wrapJR(w, 'jr'); } }, 100); setTimeout(() => clearInterval(t), 15000); } else wrapKN(w); } catch {} };
    fr.addEventListener('load', tryHook);
  }
  if (window.JR) wrapJR(window, 'entrance');
  draw();
  return { rec, label, local, hookFrame, wrapKN, go, _stacks: { done, redone } };
})();
