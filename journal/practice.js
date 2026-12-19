/* =========================================================
   練習メニュー・メニューの型・昔の記録（Notion から）
   ・その日のページの上で「📋 メニュー／✍️ 手書き／💬 振り返り」を切りかえる（画面は増やさない）
   ・メニューは本人が作る（1回の練習 = 1つ。1日に2つも作れる）。型・昔の記録から1回押すだけで入る
   ・秘書のメニューの案は出さない（本人の決まり：困った時だけ聞く）
   ・上に「🔁 前回の振り返りから」（その日より前の一番新しい振り返りの「次へ」の所だけ。メニューは勝手に変えない）
   ・iPhone は下にタブ3つ（今日・記録・さがす）
   ・保存はすべて Outbox（端末に入れてから送る）。形は ../supabase/journal.sql の jr_menus / jr_templates / jr_archive と同じ
   ・10/27 追加②：予定（カレンダー）から本部が先に作ったメニュー（from_kind='calendar'）は「📅 予定から 20:00〜23:00」と出すだけ
     （「時刻を直す」で今まで通りの入力欄。時刻か題を直すと from_kind='' になり、もう予定には合わせない）
   ・10/27 追加②：「✍️ 手書きからメニューにする」…その日の手書きを読み取った文字を、1行＝1項目にして後ろに一度で足す（「戻す」あり）
   ・10/27 追加③（本人「それぞれのメニューに対する時間は必要ない。記録したいのはメニュー」）：項目は名前とメモだけ。分の欄・各項目の時刻・合計の分は出さない
     （前のデータの minutes は消さずにそのまま持つ。新しく作る項目には入れない）
   ・10/28 追加③：予定から入ったメニュー（from_kind='calendar'）の曜日・時刻が、本人の入れたクラスに合えば、題の横に小さくクラスの名前（records.js から jr:classes で受け取る）
   ・10/28 追加④（本人「どのクラスに対しての練習メニューかを選べるように。選べたら自動的に時間も」・見本 honbu/public/mockups/journal-menu-class.html・A＝クラスの登録から）
     メニューの上に「どのクラス？」：その曜日のクラス（＋ほかのクラス…）。押すと class_id・題・始まり・終わりが入る（rules.mjs の pickClass）。
     予定から入って、まだ選んでいないメニューは、時間が近いクラスに「予定に近い」の印だけ（勝手には決めない）。2つ目のメニューは残りのクラスを先に選ぶ
   使っている部品（index.html 側）：$, state, openDate, today, parseD, WD, hhmm, escapeHtml, toast, closeSide, renderList, layout, Outbox, pageRead
   ========================================================= */
import { mergeMenu, menuKey, menuFromLines, isCalId, arcParts, arcPhotos, arcPlain, classFor, classesOn, minutesBetween, pickClass, monthOf,
  splitAmt, stepAmt, quickAmt, fmtAmt, amtLabel, replaceAmt, addAmt, removeAmt, AMT_KINDS } from './rules.mjs';
import { composeEn, composeJa, enDate } from './menu-en.mjs';
import { findNameLike } from './review-parse.mjs';
const CLOUD = !!(window.JR && window.JR.cloud);
const esc = (s) => escapeHtml(String(s ?? ''));
const isoNow = () => new Date().toISOString();
const rnd = () => Math.random().toString(36).slice(2, 8).padEnd(6, '0');
const newId = (date) => `${date}-${rnd()}`;
const tplId = () => `t-${Date.now().toString(36)}-${rnd()}`;
const clone = (o) => JSON.parse(JSON.stringify(o));
const dlabel = (d) => { if (!d) return '日付なし'; const dt = parseD(d); return `${dt.getMonth() + 1}/${dt.getDate()}（${WD[dt.getDay()]}）`; };
const ylabel = (d) => { if (!d) return '日付なし'; const dt = parseD(d); return `${dt.getFullYear()}年${dt.getMonth() + 1}月${dt.getDate()}日（${WD[dt.getDay()]}）`; };

/* ---------- その日（ほかの部品＝振り返り・さがすから使う） ---------- */
const subs = new Set();
export const Day = {
  date: null, menus: [], templates: [], loading: Promise.resolve(),
  get view() { return document.body.dataset.view; },
  on(fn) { subs.add(fn); },
  show,
};
const notify = (why) => subs.forEach((fn) => { try { fn(why); } catch (e) { console.error(e); } });

function show(view) {
  document.body.dataset.view = view;
  document.querySelectorAll('#daySeg [data-view]').forEach((b) => b.classList.toggle('on', b.dataset.view === view));
  if (view === 'ink') layout();             // 隠れていた間は手書きの大きさが分からないので、測り直す
  if (view === 'menu' && document.body.dataset.shown !== 'menu') renderMenus();   // 11/9：隠れていた間に届いたクラスなどを出す（iPad・Mac で「どのクラス？」が出なかった）
  document.body.dataset.shown = view;
  notify('view');
}
$('daySeg').addEventListener('click', (e) => { const b = e.target.closest('[data-view]'); if (b) show(b.dataset.view); });

/* ---------- 読みこみ ---------- */
let seq = 0, carry = { from_date: null, items: [] };
async function loadDay(d) {
  const my = ++seq;
  flushAll();
  Day.date = d;
  const [menus, co] = await Promise.all([
    Outbox.list('menus', 'api/menus?date=' + d, (b) => b.date === d),
    Outbox.get('api/carry-over?date=' + d),
  ]);
  if (my !== seq) return;
  menus.sort((a, b) => (a.start_time || '99').localeCompare(b.start_time || '99') || String(a.created_at).localeCompare(String(b.created_at)));
  Day.menus = menus; carry = co || { from_date: null, items: [] };
  menuBase.clear(); for (const m of menus) menuBase.set(m.id, clone(m));
  renderMenus(); notify('date');
  snRestore(); enRestore();
}
async function loadTemplates() {
  Day.templates = await Outbox.list('templates', 'api/templates');
  Day.templates.sort((a, b) => (a.sort || 0) - (b.sort || 0) || String(a.created_at).localeCompare(String(b.created_at)));
  seedPieces();
  renderTplList();
  enRestore();
}

function reload(d) { Day.loading = loadDay(d || state.date || today()); return Day.loading; }
addEventListener('jr:date', (e) => reload(e.detail));

/* ---------- 保存（少しまとめてから Outbox へ） ---------- */
const timers = new Map();          // 'menus/<id>' → [タイマー, 送る関数]
function saveLater(kind, row, ms = 500) {
  row.updated_at = isoNow();
  const k = kind + '/' + row.id;
  clearTimeout(timers.get(k)?.[0]);
  // メニューは送る前に、ほかの端末の直しが入っていないか見て合わせる（11/9。画面を離れる時などは待たずにすぐ送る）
  const go = async (fast) => {
    timers.delete(k);
    if (kind === 'menus' && !fast) await mergeBeforeSave(row);
    Outbox.put(kind, clone(row)).then(() => afterSave(kind, row.id));
  };
  timers.set(k, [setTimeout(go, ms), go]);
  setSt(kind, row.id, '保存待ち…', '');
}
function flushAll() { for (const [, [t, go]] of [...timers]) { clearTimeout(t); go(true); } }

/* ---------- 2台で直した時に合わせる（11/9 本人「A：15秒ごとに読み直して合わせる」） ----------
   前は、メニューはほかの端末の直しを読み直さず、保存は1件まるごとの上書きだった（端末2で直した項目名が、端末1で題を直すと消えた）
   ・15秒ごと・画面に戻った時：サーバーの形が前に読んだ形から変わっていたら、合わせて画面を直す（打っている途中・メモを開いている間は待つ）
   ・送る前にも、もう一度サーバーを見て合わせる
   ・合わせ方は rules.mjs の mergeMenu（自分が変えていない所は相手の直し・変えた所は自分の直し） */
const menuBase = new Map();        // id → 前に読んだ（送った）サーバーの形
async function serverMenus(d) {
  try {
    const r = await Promise.race([JR.fetch('api/menus?date=' + d), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 2500))]);
    return r.ok ? await r.json() : null;
  } catch { return null; }
}
async function mergeBeforeSave(row) {
  if (!menuBase.has(row.id) || Outbox.isOffline()) return;   // この端末で作ったばかり（まだサーバーにない）・電波がない時は、待たずに送る
  const rows = await serverMenus(row.date); if (!rows) return;
  const s = rows.find((x) => x.id === row.id); if (!s) return;
  const b = menuBase.get(row.id);
  if (b && menuKey(s) === menuKey(b)) return;               // ほかの端末は直していない
  const before = menuKey(row);
  Object.assign(row, mergeMenu(b, row, s)); menuBase.set(row.id, clone(s));
  if (menuKey(row) !== before && row.date === Day.date) menuDirtyView = true;
}
Outbox.on((it) => { if (it.kind === 'menus' && it.op === 'put') menuBase.set(it.id, clone(it.body)); });
let menuDirtyView = false, syncing = false;
const editingMenus = () => !nov.hidden || document.body.classList.contains('mi-dragging') || (document.activeElement && vMenu.contains(document.activeElement));
async function syncMenus() {
  const d = Day.date;
  if (!d || syncing || document.visibilityState !== 'visible') return;
  syncing = true;
  try {
    const rows = await serverMenus(d);
    if (!rows || d !== Day.date) return;
    for (const s of rows) {
      if (s.date !== d) continue;
      const l = Day.menus.find((m) => m.id === s.id), b = menuBase.get(s.id);
      if (!l) {                                               // ほかの端末で作ったメニュー（自分が消した途中のものは足さない）
        if (Outbox.pending('menus', s.id)) continue;
        Day.menus.push(clone(s)); menuBase.set(s.id, clone(s)); menuDirtyView = true; continue;
      }
      if (b && menuKey(s) === menuKey(b)) continue;          // サーバーは変わっていない
      const mine = timers.has('menus/' + s.id) || Outbox.pending('menus', s.id);
      const before = menuKey(l);
      Object.assign(l, mergeMenu(b, l, s)); menuBase.set(s.id, clone(s));
      if (menuKey(l) !== before) { menuDirtyView = true; if (mine && !timers.has('menus/' + s.id)) saveLater('menus', l, 0); }
    }
    // ほかの端末で消したメニュー（この端末で直していないものだけ）
    const ids = new Set(rows.map((r) => r.id));
    const gone = Day.menus.filter((m) => !ids.has(m.id) && menuBase.has(m.id) && !timers.has('menus/' + m.id) && !Outbox.pending('menus', m.id));
    if (gone.length) { Day.menus = Day.menus.filter((m) => !gone.includes(m)); gone.forEach((m) => menuBase.delete(m.id)); menuDirtyView = true; }
    if (menuDirtyView) Day.menus.sort((a, b) => (a.start_time || '99').localeCompare(b.start_time || '99') || String(a.created_at).localeCompare(String(b.created_at)));
  } finally { syncing = false; }
  showSynced();
}
function showSynced() {
  if (!menuDirtyView || editingMenus()) return;              // 打っている途中は描き直さない（次の読み直しで出す）
  menuDirtyView = false;
  if (Day.view === 'menu') renderMenus();
  renderList();
}
setInterval(syncMenus, 15000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncMenus(); });
document.addEventListener('focusout', () => setTimeout(showSynced, 50));
addEventListener('pagehide', flushAll);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
function afterSave(kind, id) {
  if (Outbox.pending(kind, id)) setSt(kind, id, '📴 端末に保存（つながったら送ります）', 'wait');
  else setSt(kind, id, '保存しました ' + hhmm(Date.now()), 'ok');
  if (kind === 'menus') renderList();
  if (kind === 'templates') renderTplList();
}
function setSt(kind, id, msg, cls) {
  const el = kind === 'menus' ? document.querySelector(`[data-menu="${id}"] .mn-st`) : kind === 'templates' ? tov.querySelector('.rv-save') : null;
  if (el) { el.textContent = msg; el.className = (kind === 'menus' ? 'mn-st ' : 'rv-save ') + cls; }
}
// 送れたら表示を「保存しました」に（電波が戻った時）
Outbox.on((it) => { if (it.op === 'put' && !timers.has(it.kind + '/' + it.id)) afterSave(it.kind, it.id); });

/* =========================================================
   メニューの項目（メニューと型で同じ部品）。名前とメモだけ（時間は書かない）
   ========================================================= */
// 数のボタン（12/10）：amt='name' は名前の後ろの数（名前の欄には数の前だけ出す）、'note' はメモの欄の数（🧩 ピースの「いつもの数」）
function amtChips(str) {
  const toks = splitAmt(str).toks;
  return `<span class="amts">${toks.map((t, j) => `<button type="button" class="amt-ch" data-amt="${j}" title="押すと数を変えられます">${esc(t.text.trim())}</button>`).join('')
    || '<button type="button" class="amt-ch add" data-amt="add" title="本数・セット・時間を足す">＋数</button>'}</span>`;
}
function itemsHTML(items, { ph = 'メモ（なくてもOK）', nph = '例：打ち込み（背負い）', amt = 'name' } = {}) {
  if (!items.length) return '<div class="mn-empty">まだ項目がありません。「＋ 足す」で入れます</div>';
  return items.map((it, i) => {
    const name = String(it.name || ''), sp = amt === 'name' ? splitAmt(name) : null, cut = sp && sp.toks.length && sp.base.trim();
    return `<div class="mi${amt ? ' has-amt' : ''}" data-i="${i}">
    <button type="button" class="grip" title="つかんで上下に動かすと順番が変わります" aria-label="つかんで動かす">≡</button>
    <input class="nm" data-f="name" value="${esc(cut ? sp.base : name)}"${cut ? ` data-tail="${esc(name.slice(sp.base.length))}"` : ''} placeholder="${esc(nph)}" maxlength="120">
    ${amt ? amtChips(amt === 'note' ? it.note : name) : ''}
    <input type="hidden" class="note" data-f="note" value="${esc(it.note)}">
    <button type="button" class="note-btn${it.note ? '' : ' empty'}" data-ph="${esc(ph)}">${it.note ? esc(it.note) : esc(ph)}</button>
    <span class="ops"><button class="ib sm" data-act="up" title="上へ" ${i === 0 ? 'disabled' : ''}>↑</button><button class="ib sm" data-act="down" title="下へ" ${i === items.length - 1 ? 'disabled' : ''}>↓</button><button class="ib sm" data-act="rm" title="この項目を消す">✕</button></span>
  </div>`; }).join('');
}
const count = (items) => `${items.length}つ`;
// 項目の入力 → 中身を直す（並びは変えないので、描き直さない）
function itemInput(items, t) {
  const row = t.closest('.mi'); if (!row || !t.dataset.f) return false;
  const it = items[+row.dataset.i]; if (!it) return false;
  if (t.dataset.f !== 'name' && t.dataset.f !== 'note') return false;
  // 名前の欄に数の前だけ出している時は、後ろの数（data-tail）をつけて残す
  it[t.dataset.f] = t.dataset.f === 'name' && t.dataset.tail ? (t.value.trim() ? t.value.replace(/[\s　]+$/, '') + t.dataset.tail : t.dataset.tail.trim()) : t.value;
  if (t.dataset.f === 'note') showNote(row.querySelector('.note-btn'), t.value);
  return true;
}
// メモは押すと大きな入力画面が出る（全文が見える・10/27 本人の希望）。一覧では全文を折り返して出す
function showNote(b, v) {
  if (!b) return;
  b.textContent = v || b.dataset.ph || 'メモ（なくてもOK）'; b.classList.toggle('empty', !v);
}
const nov = document.createElement('div');
nov.className = 'rv-ov note-ov'; nov.hidden = true;
nov.innerHTML = '<div class="note-pop"><div class="note-head"><b class="note-ttl"></b><button type="button" class="btn note-done">完了</button></div><textarea class="note-tx" maxlength="500" placeholder="メモ（なくてもOK）"></textarea></div>';
document.body.appendChild(nov);
const ntx = nov.querySelector('.note-tx');
let noteIn = null;   // いま直しているメモ（項目の hidden の欄）
let composing = false;   // 日本語の変換の途中（この間は保存しない。途中で触ると変換の候補が出ずにひらがなで確定してしまう）
// iPhone のキーボードが出ても、入力画面が見えている所に入るように
// 11/3 本人「メモを押すと画面が真っ白になってフリーズする」：前は見えている所が動くたび（scroll）に入力画面も動かしていた
//   → 入力画面が動く → Safari が文字の場所を見せようとまた動かす → … の追いかけっこで固まることがある
//   → 入力画面は画面の上にくっつけたまま動かさず、高さだけを、キーボードが出た・引っこんだ時（resize）に合わせる（1コマに1回・変わった時だけ）
// 11/9 本人「メモを開くと、打っている文字が画面に出ない」：11/3 の直しで入力画面を上にくっつけたままにしたので、
//   キーボードが出て Safari が見えている所を下へずらすと（vv.offsetTop > 0）、入力画面の上の方（題・打っている行）が画面の上に隠れていた
//   → ずれた分だけ入力画面も下げる（translateY）。ただし追いかけっこにならないよう、ずれが落ち着いてから（0.15秒動きがない時）1回だけ・
//     変わった時だけ・1回開くごとに続けて直すのは6回まで（キーボードが出る・引っこむでリセット）
const vv = window.visualViewport;
let fitRaf = 0, fitH = -1, fitY = 0, fitT = 0, fitN = 0;
function fitNote() {
  if (nov.hidden || fitRaf) return;
  fitRaf = requestAnimationFrame(() => {
    fitRaf = 0;
    if (nov.hidden) return;
    const h = Math.round(vv ? vv.height : innerHeight);
    if (Math.abs(h - fitH) < 2) return;
    fitH = h; fitN = 0; nov.style.height = h + 'px';
    placeNote();
  });
}
function placeNote() {
  if (nov.hidden || !vv) return;
  clearTimeout(fitT);
  fitT = setTimeout(() => {
    if (nov.hidden) return;
    const y = Math.max(0, Math.round(vv.offsetTop));
    if (Math.abs(y - fitY) < 2 || fitN >= 6) return;
    fitN++; fitY = y; nov.style.transform = y ? `translateY(${y}px)` : '';
  }, 150);
}
if (vv) { vv.addEventListener('resize', fitNote); vv.addEventListener('scroll', placeNote); }
// 開いている間に一覧が描き直されても（クラス・型の読みこみなど）、打った文字が消えた欄に入らないように、毎回いまの欄をさがす
let noteMenu = null, noteI = -1;
function liveNoteIn() {
  if (noteIn && noteIn.isConnected) return noteIn;
  const box = noteMenu ? vMenu.querySelector(`[data-menu="${noteMenu}"]`) : tov;
  noteIn = box ? box.querySelector(`.mi[data-i="${noteI}"] input.note`) : null;
  return noteIn;
}
function pushNote() {
  const inp = liveNoteIn();
  if (!inp || inp.value === ntx.value) return;
  inp.value = ntx.value; inp.dispatchEvent(new Event('input', { bubbles: true }));
}
function openNote(b) {
  const row = b.closest('.mi'); noteIn = row.querySelector('input.note');
  noteMenu = row.closest('[data-menu]')?.dataset.menu || null; noteI = +row.dataset.i;
  nov.querySelector('.note-ttl').textContent = (row.querySelector('.nm').value || '').trim() || 'メモ';
  ntx.placeholder = b.dataset.ph || 'メモ（なくてもOK）';
  ntx.value = noteIn.value; nov.hidden = false; fitH = -1; fitY = 0; fitN = 0; nov.style.transform = ''; fitNote();
  ntx.focus({ preventScroll: true }); ntx.setSelectionRange(ntx.value.length, ntx.value.length);
}
function closeNote() { composing = false; pushNote(); nov.hidden = true; noteIn = null; noteMenu = null; clearTimeout(fitT); nov.style.transform = ''; fitY = 0; ntx.blur(); }
// 打つたびに項目へ（いつもの保存の流れにのせる）。変換の途中は待って、決まってから
ntx.addEventListener('compositionstart', () => { composing = true; });
ntx.addEventListener('compositionend', () => { composing = false; pushNote(); });
ntx.addEventListener('input', (e) => { if (composing || e.isComposing) return; pushNote(); });
ntx.addEventListener('blur', () => { if (!composing) pushNote(); });
nov.querySelector('.note-done').addEventListener('click', closeNote);
nov.addEventListener('click', (e) => { if (e.target === nov) closeNote(); });
document.addEventListener('keydown', (e) => { if (!nov.hidden && e.key === 'Escape' && !e.isComposing) closeNote(); });
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.mi .note-btn'); if (!b) return;
  e.preventDefault(); e.stopPropagation(); openNote(b);
}, true);
// 足す・消す・並べかえ → true なら描き直す
function itemAct(items, act, i) {
  if (act === 'add-item') { items.push({ name: '', note: '' }); return true; }
  if (act === 'up' && i > 0) { [items[i - 1], items[i]] = [items[i], items[i - 1]]; return true; }
  if (act === 'down' && i < items.length - 1) { [items[i + 1], items[i]] = [items[i], items[i + 1]]; return true; }
  if (act === 'rm') { items.splice(i, 1); return true; }
  return false;
}
/* ---------- つかんで並べかえ（11/25 本人「メニューをドラッグ＆ドロップして前後の順番を変えられるとうれしい」） ----------
   ・左の ≡ をつかんだ時だけ動く（≡ の外を指でなでるのは今まで通りスクロール）。≡ は touch-action:none なので、つかんでもページは動かない
   ・指：≡ を少し（0.18秒）押さえるか、そのまま動かすと持ち上がる／マウス・ペン：そのままドラッグ
   ・動かしている項目は指について来て、ほかの項目がよける。画面の上下のはしに近づくと自動でスクロール
   ・離したら onMove(並び, 元の番号, 新しい番号) → その場で保存（↑↓ ボタンと同じ流れ） */
const itemMove = (items, from, to) => { const [x] = items.splice(from, 1); items.splice(to, 0, x); };
function scrollerOf(el) {
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    const oy = getComputedStyle(n).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight) return n;
  }
  return document.scrollingElement || document.documentElement;
}
function dragSort(root, onMove) {
  root.addEventListener('pointerdown', (e) => {
    const g = e.target.closest && e.target.closest('.mi > .grip'); if (!g || !root.contains(g) || e.button > 0) return;
    const row = g.closest('.mi'), list = row.parentElement, rows = [...list.children].filter((x) => x.classList.contains('mi'));
    if (rows.length < 2) return;
    e.preventDefault();
    const from = rows.indexOf(row), sc = scrollerOf(list), id = e.pointerId;
    let started = false, holdT = 0, raf = 0, y0 = e.clientY, y = e.clientY, st0 = 0, off0 = 0;
    try { g.setPointerCapture(id); } catch {}
    const flip = (el, dy) => { el.style.transition = 'none'; el.style.transform = `translateY(${dy}px)`; void el.offsetHeight; el.style.transition = 'transform .15s'; el.style.transform = ''; };
    const place = () => {
      for (let k = 0; k < 50; k++) {
        const t = (y - y0) + (sc.scrollTop - st0) - (row.offsetTop - off0), mid = row.offsetTop + t + row.offsetHeight / 2;
        row.style.transform = `translateY(${t}px) scale(1.02)`;
        let p = row.previousElementSibling; while (p && !p.classList.contains('mi')) p = p.previousElementSibling;
        let n = row.nextElementSibling; while (n && !n.classList.contains('mi')) n = n.nextElementSibling;
        // つかんでいる項目は動かさず、となりを動かす（つかんだ項目を DOM から外すと、つかみ（pointer capture）が切れる）
        if (p && mid < p.offsetTop + p.offsetHeight / 2) { const o = p.offsetTop; list.insertBefore(p, row.nextSibling); flip(p, o - p.offsetTop); continue; }
        if (n && mid > n.offsetTop + n.offsetHeight / 2) { const o = n.offsetTop; list.insertBefore(n, row); flip(n, o - n.offsetTop); continue; }
        break;
      }
    };
    const tick = () => {
      raf = 0; if (!started) return;
      const r = sc === document.scrollingElement || sc === document.documentElement ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect();
      const tab = document.getElementById('tabbar'), tb = tab && getComputedStyle(tab).display !== 'none' ? tab.getBoundingClientRect().top : Infinity;
      const head = sc.querySelector && sc.querySelector(':scope > .top');   // 上にくっついている日付の帯の下から数える（帯の下に隠れないように）
      const top = Math.max(r.top, head ? head.getBoundingClientRect().bottom : r.top) + 50, bottom = Math.min(r.bottom, tb) - 70;
      const v = y < top ? -Math.min(18, (top - y) / 4) : y > bottom ? Math.min(18, (y - bottom) / 4) : 0;
      if (v) { const b = sc.scrollTop; sc.scrollTop += v; if (sc.scrollTop !== b) place(); }
      raf = requestAnimationFrame(tick);
    };
    const begin = () => {
      if (started) return;
      started = true; clearTimeout(holdT);
      document.activeElement?.blur?.();
      st0 = sc.scrollTop; off0 = row.offsetTop;   // y0 は押した所のまま（動かし始めの数px も数える。項目が指より遅れないように）
      row.classList.add('dragging'); document.body.classList.add('mi-dragging');
      place(); raf = requestAnimationFrame(tick);
    };
    if (e.pointerType === 'touch') holdT = setTimeout(begin, 180);
    const move = (ev) => {
      if (ev.pointerId !== id) return;
      y = ev.clientY;
      if (!started) { if (Math.abs(y - y0) > 6) begin(); else return; }
      ev.preventDefault(); place();
    };
    const end = (ev) => {
      if (ev.pointerId !== id) return;
      clearTimeout(holdT); cancelAnimationFrame(raf);
      removeEventListener('pointermove', move, true); removeEventListener('pointerup', end, true); removeEventListener('pointercancel', end, true);
      if (!started) return;
      row.classList.remove('dragging'); document.body.classList.remove('mi-dragging');
      row.style.transform = ''; row.style.transition = '';
      const to = [...list.children].filter((x) => x.classList.contains('mi')).indexOf(row);
      if (to !== from && to >= 0) onMove(row, from, to);
    };
    addEventListener('pointermove', move, true); addEventListener('pointerup', end, true); addEventListener('pointercancel', end, true);   // 画面全体で受ける（指が ≡ の外に出ても続く）
  });
  // ≡ を押さえた時に、文字の選択・拡大鏡・右クリックのメニューが出ないように
  root.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.mi > .grip')) e.preventDefault(); });
}
function refreshCount(box, items) {
  const sub = box.querySelector('.mn-count'); if (sub) sub.textContent = count(items);
}
// 消すボタンは2回押し（1回目で「本当に消す」に変わる）
function sure(b, label) {
  if (b.dataset.sure) return true;
  b.dataset.sure = '1'; const was = b.textContent; b.textContent = label;
  setTimeout(() => { b.textContent = was; delete b.dataset.sure; }, 3000);
  return false;
}

/* =========================================================
   📋 メニュー（その日のページの中）
   ========================================================= */
const vMenu = $('vMenu');
let classes = [];
addEventListener('jr:classes', (e) => {
  const next = Array.isArray(e.detail) ? e.detail : [], key = (a) => JSON.stringify(a.map((c) => [c.id, c.name, c.days, c.start_time, c.end_time]));
  if (key(next) === key(classes)) return;            // 変わっていなければ描き直さない（メモを打っている途中などに消えないように）
  classes = next.map((c) => ({ ...c })); if (Day.view === 'menu') renderMenus();
});
const fromLabel = (m) => fromLabel0(m);   // クラスは上の「どのクラス？」に出す
// どのクラス？（10/28 追加④）
const others = new Set();                 // 「ほかのクラス…」を開いているメニュー
const clsTime = (c) => (c.start_time ? `${c.start_time}${c.end_time ? '〜' + c.end_time : ''}` : '時間なし');
function classHTML(m) {
  if (!classes.length) return `<div class="mn-cls"><button class="lnk" data-act="cls-setup">⚙️ クラスを登録すると、ここで選べます（時間も自動で入ります）</button></div>`;
  const on = m.class_id ? classes.find((c) => c.id === m.class_id) || null : null;
  const guess = on ? null : classFor(m, classes);
  const day = classesOn(m.date, classes), open = others.has(m.id);
  let list = open ? classes.slice() : day.slice();
  for (const c of [guess, on]) if (c && !list.includes(c)) list.unshift(c);
  const chip = (c) => `<button class="cls-ch${c === on ? ' on' : ''}${c === guess ? ' sug' : ''}" data-act="cls-pick" data-c="${esc(c.id)}">${c === on ? '✓ ' : ''}${esc(c.name)}${c === guess ? '<span class="cls-badge">予定に近い</span>' : ''}<i>${esc(clsTime(c))}</i></button>`;
  const more = open ? '<button class="cls-ch ghost" data-act="cls-setup">⚙️ クラスの登録</button>'
    : (classes.some((c) => !list.includes(c)) ? '<button class="cls-ch ghost" data-act="cls-more">ほかのクラス…</button>' : '');
  const none = on || (m.class_id && !on) ? '<button class="cls-ch ghost" data-act="cls-pick" data-c="">なし</button>' : '';
  const wd = WD[parseD(m.date).getDay()];
  const sub = on ? '押すと変えられる' : (day.length ? `${wd}曜のクラス` : `${wd}曜のクラスはありません`);
  const fo = on && window.JournalRecords && JournalRecords.focusOf ? String(JournalRecords.focusOf(monthOf(m.date), on.id) || '').trim() : '';
  return `<div class="mn-cls"><div class="mn-cls-h">どのクラス？<small>${sub}</small></div><div class="cls-chips">${list.map(chip).join('')}${more}${none}</div>
    ${fo ? `<div class="mn-focus">🎯 今月の重点：${esc(fo)}</div>` : ''}</div>`;
}
// 2つ目からのメニュー：ほかのメニューでクラスを選んでいれば、その曜日の残りのクラスを先に選んでおく
function withNextClass(nm) {
  if (!Day.menus.some((x) => x.class_id)) return nm;
  const rest = classesOn(nm.date, classes).filter((c) => !Day.menus.some((x) => x.class_id === c.id));
  return rest.length ? pickClass(nm, rest[0]) : nm;
}
function fromLabel0(m) {
  if (m.from_kind === 'template') { const t = Day.templates.find((x) => x.id === m.from_id); return `<span class="chip">📦「${esc(t ? t.name : '…')}」から</span>`; }
  if (m.from_kind === 'notion') return '<span class="chip">昔の記録（Notion）から</span>';
  if (m.from_kind === 'page') return '<span class="chip">✍️ 手書きから</span>';
  if (!m.from_kind && isCalId(m.id) && !m.class_id) return '<span class="chip">📅 予定から（手で直したので予定とは別）</span>';
  return '';
}
// 開始時刻：予定から入っている時は表示だけ（「時刻を直す」で入力欄）
const fixing = new Set();
const isCal = (m) => m.from_kind === 'calendar' && !!m.start_time;
function atHTML(m) {
  if ((isCal(m) || (m.class_id && m.start_time)) && !fixing.has(m.id)) {
    const n = minutesBetween(m.start_time, m.end_time);
    return `<div class="mn-at cal"><span class="mn-cal">${isCal(m) ? '📅 予定から' : '🕒'} ${esc(m.start_time)}${m.end_time ? '〜' + esc(m.end_time) : ''}${n ? `<small>・${n}分</small>` : ''}</span><button class="lnk" data-act="fix-time">時刻を直す</button></div>`;
  }
  return `<div class="mn-at-row"><label class="mn-at">開始<input type="time" data-k="start_time" value="${esc(m.start_time || '')}"></label><label class="mn-at">終わり<input type="time" data-k="end_time" value="${esc(m.end_time || '')}"></label></div>`;
}
function renderMenus() {
  const d = Day.date; if (!d) return;
  const ae = document.activeElement;
  if (ae && vMenu.contains(ae) && ae.matches('input, textarea')) return;   // 打っている途中は描き直さない（文字が消えないように）
  if (!nov.hidden) return;                 // メモの大きな入力画面を開いている間も描き直さない
  if (!npov.hidden) return;                // 数の板を開いている間も（押している数のボタンが消えないように）
  const co = carry.items.length ? `<div class="todo" id="carry"><b>🔁 前回の振り返りから（${dlabel(carry.from_date)}）</b>
      <ul>${carry.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul><small>「次へ」の印をつけた所だけ。メニューは自分で決めます（勝手には変えません）</small></div>` : '';
  const cards = Day.menus.map((m) => `<section class="card glass mn" data-menu="${m.id}">
      ${classHTML(m)}
      <div class="mn-head">
        <input class="mn-title" data-k="title" value="${esc(m.title)}" placeholder="練習の名前（例：練習・小学生クラス）" maxlength="120">
        ${atHTML(m)}
      </div>
      <div class="mn-sub"><span class="mn-count">${count(m.items)}</span>${fromLabel(m)}<span class="mn-st"></span></div>
      ${setsHTML(m)}
      <div class="mn-items">${itemsHTML(m.items)}</div>
      ${piecesHTML(m)}
      <div class="row"><button class="btn sub" data-act="add-item">＋ 足す</button><button class="btn sub" data-act="from-ink">✍️ 手書きからメニューにする</button><button class="btn sub" data-act="to-tpl">📦 セットとして保存</button><button class="btn sub" data-act="to-en">🌐 英語にする${m.en ? '<small class="en-has">✏️ 直した英語あり</small>' : ''}</button><button class="lnk del" data-act="del-menu">このメニューを消す</button></div>
    </section>`).join('');
  const create = `<section class="card glass mn-new">
      <h3>${Day.menus.length ? '＋ もう1つメニューを作る <span>1日に2回の練習など</span>' : '📋 この日のメニューはまだありません'}</h3>
      ${tplChips('new')}
      ${Day.menus.length ? '' : '<div class="tpl-chips"><button class="tpl-chip" data-act="new-from-ink">✍️ 手書きからメニューにする</button></div>'}
      <div class="mn-help"><button class="lnk" data-act="ask">💡 困った時は秘書に聞く</button><span id="askMsg" hidden>本部の秘書に聞いてください（本番で本部とつなぎます）</span></div>
    </section>`;
  const mv = Day.menus.length ? `<div class="mv-row"><button class="btn sub" data-act="move-day">📅 別の日へ移す</button><small>ちがう日に書いてしまったとき</small></div>` : '';
  vMenu.innerHTML = co + cards + mv + create;
  Day.menus.forEach((m) => { if (Outbox.pending('menus', m.id)) setSt('menus', m.id, '📴 端末に保存（つながったら送ります）', 'wait'); });
}
// 型のボタン（1回押すだけで入る）。new = 新しいメニューを作る／fill = 空のメニューに入れる
function tplChips(mode) {
  const ts = setList();
  return `<div class="tpl-chips">${mode === 'new' ? '<button class="tpl-chip blank" data-act="new-blank">＋ 白紙から作る</button>' : ''}
    ${ts.map((t) => `<button class="tpl-chip" data-act="${mode}-tpl" data-t="${t.id}">📋 ${esc(t.name)}から<small>${t.items.length}つ</small></button>`).join('')}
    ${!ts.length && mode === 'new' ? '<span class="mn-empty">型はまだありません（左の「練習メニューの型」で作る・メニューを「型として保存」）</span>' : ''}</div>`;
}
function newMenu(d, { items, from_kind = '', from_id = '', title } = {}) {
  const now = isoNow();
  return { id: newId(d), date: d, title: title || (Day.menus.length ? '練習（2回目）' : '練習'), start_time: null, end_time: null,
    items: items ? clone(items) : [{ name: '', note: '' }], from_kind, from_id, class_id: '', created_at: now, updated_at: now };
}
function addMenu(m) {
  if (m.date === Day.date) { Day.menus.push(m); document.activeElement?.blur?.(); renderMenus(); }
  saveLater('menus', m, 0);
}
const menuOf = (el) => { const c = el.closest('[data-menu]'); return c && Day.menus.find((m) => m.id === c.dataset.menu); };

vMenu.addEventListener('input', (e) => {
  const t = e.target, m = menuOf(t); if (!m) return;
  if (t.dataset.k) {
    m[t.dataset.k] = /_time$/.test(t.dataset.k) ? (t.value || null) : t.value;
    // 予定から入ったメニューの時刻・題を本人が直した → もう予定には合わせない（本部の calendarMenus は from_kind='calendar' の行だけ直す）
    if (m.from_kind === 'calendar') { m.from_kind = ''; fixing.delete(m.id); }
  }
  else if (!itemInput(m.items, t)) return;
  refreshCount(t.closest('[data-menu]'), m.items);
  saveLater('menus', m);
});
vMenu.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const act = b.dataset.act, m = menuOf(b);
  if (act === 'ask') { $('askMsg').hidden = false; return; }
  if (act === 'cls-setup') { window.JournalRecords?.openClasses(); return; }
  if (act === 'new-blank') { const nm = withNextClass(newMenu(Day.date)); addMenu(nm); setTimeout(() => vMenu.querySelector(`[data-menu="${nm.id}"] .nm`)?.focus(), 30); return; }
  if (act === 'new-tpl') { openSetPop(null, b.dataset.t); return; }   // 12/19：押すと中身 →「✓ この日のメニューにする」で作る
  if (act === 'new-from-ink') return fromInk(null, b);
  if (act === 'move-day') return openMove();
  if (!m) return;
  if (act === 'from-ink') return fromInk(m, b);
  if (act === 'cls-more') { others.add(m.id); document.activeElement?.blur?.(); renderMenus(); return; }
  if (act === 'cls-pick') {
    const c = classes.find((x) => x.id === b.dataset.c) || null, prev = classes.find((x) => x.id === m.class_id) || null;
    Object.assign(m, pickClass(m, c, prev)); others.delete(m.id); fixing.delete(m.id);
    Day.menus.sort((a, b2) => (a.start_time || '99').localeCompare(b2.start_time || '99') || String(a.created_at).localeCompare(String(b2.created_at)));
    saveLater('menus', m, 0); document.activeElement?.blur?.(); renderMenus(); return;
  }
  // 📦 セット・🧩 ピース（12/10）
  if (act === 'set-in') { openSetPop(m, b.dataset.t); return; }   // 12/19 本人：1回押すと中身の小窓 →「✓ このメニューに入れる」で入る
  if (act === 'set-open') { const t = setList().find((x) => x.id === b.dataset.t); if (t) openTemplate(t); return; }
  if (act === 'set-edit') { setEdit = !setEdit; document.activeElement?.blur?.(); renderMenus(); return; }
  if (act === 'set-new') { $('tplNew').click(); return; }
  if (act === 'pz-add') { const p = pieceItems()[+b.dataset.p]; if (p) putPiece(m, joinAmt(p.name, p.note)); return; }
  if (act === 'pz-all') { if (allOpen.has(m.id)) allOpen.delete(m.id); else allOpen.add(m.id); document.activeElement?.blur?.(); renderMenus(); return; }
  if (act === 'pz-edit') { openTemplate(ensurePieceRow()); return; }
  if (act === 'rm') {   // 外したら下に「戻す」（6秒）
    const i = +(b.closest('.mi')?.dataset.i ?? -1), it = m.items[i]; if (!it) return;
    const before = clone(m.items); m.items.splice(i, 1);
    saveLater('menus', m); document.activeElement?.blur?.(); renderMenus();
    bar(`「${String(it.name || '').trim() || '名前なし'}」を外しました`, () => { m.items = before; saveLater('menus', m, 0); renderMenus(); });
    return;
  }
  if (act === 'fix-time') { fixing.add(m.id); document.activeElement?.blur?.(); renderMenus(); setTimeout(() => vMenu.querySelector(`[data-menu="${m.id}"] [data-k=start_time]`)?.focus(), 30); return; }
  if (act === 'fill-tpl') { const t = Day.templates.find((x) => x.id === b.dataset.t); if (!t) return; m.items = clone(t.items); m.from_kind = 'template'; m.from_id = t.id; }
  else if (act === 'to-tpl') { return openSetName(m); }
  else if (act === 'to-en') { return openEn('menu', m); }
  else if (act === 'del-menu') {
    if (!sure(b, '本当に消す？（もう一度押す）')) return;
    Day.menus = Day.menus.filter((x) => x !== m); clearTimeout(timers.get('menus/' + m.id)?.[0]); timers.delete('menus/' + m.id);
    Outbox.del('menus', m.id).then(() => renderList()); renderMenus(); return;
  }
  else if (!itemAct(m.items, act, +(b.closest('.mi')?.dataset.i ?? -1))) return;
  saveLater('menus', m);
  document.activeElement?.blur?.(); renderMenus();
  if (act === 'add-item') vMenu.querySelector(`[data-menu="${m.id}"] .mi:last-child .nm`)?.focus();
});
dragSort(vMenu, (row, from, to) => {
  const m = Day.menus.find((x) => x.id === row.closest('[data-menu]')?.dataset.menu); if (!m) return renderMenus();
  itemMove(m.items, from, to); saveLater('menus', m); renderMenus();
});

/* =========================================================
   ✍️ 手書き → メニュー（ボタンひとつ）
   ・その日の手書きを読み取った文字（本人が直した文字ならそれ）を、1行＝1項目にして、今のメニューの後ろに一度で足す
   ・まだ文字になっていない時：試作はその場で読む（reader.js）。公開版は本部の Mac が読むのを待つ
   ========================================================= */
async function inkText() {
  const pg = state.page;
  if (!pg || pg.date !== Day.date) return { none: true };
  const r = pg.read, ink = pg.ink || [], has = (x) => !!(x && String(x.text || '').trim());
  if (r && r.edited && has(r)) return { text: r.text };                  // 本人が直した文字
  if (!ink.length) return has(r) ? { text: r.text } : { none: true };
  if (has(r) && !pageRead.stale()) return { text: r.text };
  if (CLOUD) return { wait: true };
  await pageRead.run(false);                                              // 試作：その場で読む（この Mac の中だけ）
  const r2 = state.page.read;
  if (has(r2) && !pageRead.stale()) return { text: r2.text };
  return r2 && !pageRead.stale() ? { empty: true } : { fail: true };
}
let inkBusy = false;
async function fromInk(m, btn) {
  if (inkBusy) return;
  inkBusy = true; const was = btn.textContent; btn.disabled = true; btn.textContent = '✍️ 読み取り中…';
  let got;
  try { got = await inkText(); } finally { inkBusy = false; btn.disabled = false; btn.textContent = was; }
  if (got.none) return bar('この日の手書きがまだありません（✍️ 手書き で書いてから押します）');
  if (got.wait) return bar('まだ文字になっていません（本部の Mac が数分で読み取ります）');
  if (got.fail) return bar('読み取りできませんでした（✍️ 手書き の「読み直す」のあとで、もう一度）');
  const items = menuFromLines(got.text || '');
  if (!items.length) return bar('手書きの中に、メニューにできる行がありませんでした');
  if (!m) {
    const nm = newMenu(Day.date, { items, from_kind: 'page', from_id: Day.date });
    addMenu(nm);
    return bar(`手書きから ${items.length}つ入れました`, () => {
      Day.menus = Day.menus.filter((x) => x !== nm); clearTimeout(timers.get('menus/' + nm.id)?.[0]); timers.delete('menus/' + nm.id);
      Outbox.del('menus', nm.id).then(() => renderList()); renderMenus();
    });
  }
  const before = clone(m.items);
  const blank = m.items.every((it) => !String(it.name || '').trim() && !String(it.note || '').trim());   // 白紙の項目だけなら、置きかえる
  m.items = (blank ? [] : m.items).concat(items);
  saveLater('menus', m, 0); document.activeElement?.blur?.(); renderMenus();
  bar(`手書きから ${items.length}つ足しました`, () => { m.items = before; saveLater('menus', m, 0); renderMenus(); });
}
// 下に数秒だけ出す知らせ（「戻す」つき）
const undoBar = document.createElement('div');
undoBar.className = 'undo-bar'; undoBar.hidden = true; undoBar.innerHTML = '<span></span><button class="lnk" type="button">戻す</button>';
document.body.appendChild(undoBar);
let undoFn = null, undoT = 0;
function bar(msg, undo, ms) {
  undoBar.querySelector('span').textContent = msg;
  undoBar.querySelector('button').hidden = !undo; undoFn = undo || null;
  undoBar.hidden = false; clearTimeout(undoT);
  undoT = setTimeout(() => { undoBar.hidden = true; undoFn = null; }, ms || (undo ? 6000 : 5000));
}
undoBar.querySelector('button').addEventListener('click', () => { const f = undoFn; undoFn = null; undoBar.hidden = true; clearTimeout(undoT); if (f) { f(); toast('戻しました'); } });

/* =========================================================
   🧩 ピース・📦 いつものセット（12/10 本人：見本 C×X「いつものメニューをパッパと入れる」・honbu/work/柔道日誌ピース/C_合体.png）
   ・📦 セット＝今までの「練習メニューの型」（jr_templates）。押すとその型が丸ごと入る（空のメニューなら置きかえ・項目があれば後ろに足す）
   ・🧩 ピース＝型の表の特別な1行（id 'jr-pieces'）。items の name＝ピースの名前、note＝いつもの数（例 3分×5）。押すと「名前 数」で1つ足す
     → 表は足さない・変えない（今の型と同じ保存のしかた）。型の一覧・「型から」には出さない
   ・はじめの1回だけ（ピースの行がまだない・つながっている時）、10/30〜12/9 の日誌によく出た 18 こ・クラスのセット 4 つを入れる
     （同じ名前の型がもうあれば、そのセットは入れない。ピースの行があれば二度と入れない＝消したものは戻ってこない）
   ・長押し：ピース＝数を変えて足す・いつもの数にする／セット＝中身を全部見る。「…」で切れた名前も長押しで全文
   ・外した項目は下に「戻す」（6秒）。書いたらすぐ自動で保存（今までと同じ Outbox）
   ========================================================= */
const PIECES_ID = 'jr-pieces';
const PIECE_SEED = [
  ['打ち込み', '200本'], ['3人打ち込み', '5本×6'], ['持ち上げ打ち込み', '30秒×3'], ['スピード打ち込み', '20秒×5'], ['シチュエーション打ち込み', '30秒×4'],
  ['立技打ち込み', ''], ['打ち込みサーキット', '×2'], ['投げ込み', '5本×3'], ['寝技打ち込み', '1分×3'], ['寝技乱取り', '45秒×5'], ['世界一周', ''],
  ['乱取り', '3分×5'], ['組み手乱取り', '30秒×8'], ['2人組トレ', ''], ['サーキット', ''], ['30秒ダッシュ', '×5'], ['内股ケンケン', ''], ['両足ジャンプ', ''],
].map(([name, note]) => ({ name, note }));
const SET_SEED = [
  ['jr-set-extra', 'エクストラ', [['打ち込み', '200本'], ['3人打ち込み', '5本×6'], ['スピード打ち込み', '20秒×5'], ['投げ込み', '5本×3'], ['乱取り', '3分×6'], ['打ち込みサーキット', '×2'], ['30秒ダッシュ', '×5']]],
  ['jr-set-advance', 'アドバンス', [['2人組トレ', ''], ['寝技打ち込み', '1分×3'], ['寝技乱取り', '45秒×5'], ['立技打ち込み', ''], ['シチュエーション打ち込み', '30秒×4'], ['打ち込みサーキット', ''], ['乱取り', '3分×5']]],
  ['jr-set-adult', 'アダルト', [['サーキット', ''], ['3人打ち込み', ''], ['打ち込み', '30秒×5'], ['投げ込み', ''], ['今日の技', ''], ['乱取り', '2分×5']]],
  ['jr-set-weekend', '週末 Judo', [['打ち込み', '200本'], ['持ち上げ打ち込み', ''], ['組み手反復', ''], ['投げ込み', '3本×5'], ['乱取り', '2分×8'], ['打ち込みサーキット', ''], ['30秒ダッシュ', '×4']]],
];
const joinAmt = (name, amt) => [String(name || '').trim(), String(amt || '').trim()].filter(Boolean).join(' ');
const isPieces = (t) => !!t && t.id === PIECES_ID;
const setList = () => Day.templates.filter((t) => !isPieces(t));
const pieceRow = () => Day.templates.find(isPieces) || null;
const pieceItems = () => (pieceRow() ? pieceRow().items : PIECE_SEED).filter((p) => String(p.name || '').trim());
function seedPieces() {
  if (pieceRow() || Outbox.isOffline()) return;
  const now = isoNow(), names = new Set(Day.templates.map((t) => normName(t.name)));
  const add = (t) => { Day.templates.push(t); saveLater('templates', t, 0); };
  let sort = Day.templates.length;
  for (const [id, name, items] of SET_SEED) {
    if (names.has(normName(name)) || Day.templates.some((t) => t.id === id)) continue;
    add({ id, name, items: items.map(([n, a]) => ({ name: joinAmt(n, a), note: '' })), sort: sort++, created_at: now, updated_at: now });
  }
  add({ id: PIECES_ID, name: '🧩 ピース', items: clone(PIECE_SEED), sort: 9999, created_at: now, updated_at: now });
}
function ensurePieceRow() {
  if (pieceRow()) return pieceRow();
  const now = isoNow(), t = { id: PIECES_ID, name: '🧩 ピース', items: clone(PIECE_SEED), sort: 9999, created_at: now, updated_at: now };
  Day.templates.push(t); saveLater('templates', t, 0); return t;
}
const normName = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s　・（）()「」]/g, '');
// 今日のクラスのセット：メニューのクラス（なければ予定に近いクラス）の名前か、メニューの題に、セットの名前がふくまれる
function todaySet(m) {
  const c = (m.class_id && classes.find((x) => x.id === m.class_id)) || classFor(m, classes) || null;
  const words = [c && c.name, m.title].map(normName).filter((w) => w && w !== '練習');
  return setList().find((t) => { const n = normName(t.name); return n && words.some((w) => w.includes(n) || n.includes(w)); }) || null;
}
const hasPiece = (m, p) => { const n = normName(p.name); return m.items.some((it) => normName(it.name).startsWith(n)); };
const allOpen = new Set();      // 「すべて」を開いているメニュー
let setEdit = false;            // 📦 セットを直すとき（押すと中身を開く）
function setsHTML(m) {
  const ts = setList(), tod = todaySet(m);
  const order = tod ? [tod, ...ts.filter((t) => t !== tod)] : ts;
  const btn = (t) => `<button class="pz-set${t === tod ? ' today' : ''}${setEdit ? ' edit' : ''}" data-act="${setEdit ? 'set-open' : 'set-in'}" data-t="${esc(t.id)}" data-long="set" title="${esc(t.name)}"><b>${setEdit ? '✏️ ' : ''}${esc(t.name)}</b><small>${t === tod ? '今日のクラス・' : ''}${t.items.length}つ</small></button>`;
  return `<div class="pz-box pz-sets"><div class="pz-h"><b>📦 セットで入れる</b><small>${setEdit ? '押すと中身を直せます' : '押すと中身 →「✓ 入れる」で入る'}</small>
      <button class="lnk" data-act="set-edit">${setEdit ? '✓ 直し終わる' : '✏️ 直す'}</button></div>
    <div class="pz-row">${order.map(btn).join('')}${setEdit ? '<button class="pz-set ghost" data-act="set-new"><b>＋ 新しいセット</b><small>空から作る</small></button>' : ''}
      ${!ts.length && !setEdit ? '<span class="mn-empty">セットはまだありません（「📋 型として保存」か「✏️ 直す」で作る）</span>' : ''}</div></div>`;
}
function piecesHTML(m) {
  const ps = pieceItems().map((p, i) => ({ ...p, i }));
  const rest = ps.filter((p) => !hasPiece(m, p)), open = allOpen.has(m.id);
  const show = open ? ps : (rest.length ? rest : ps).slice(0, 9);
  const more = ps.length > show.length || open ? `<button class="pz-chip ghost" data-act="pz-all">${open ? 'たたむ ▴' : `すべて（${ps.length}）▾`}</button>` : '';
  return `<div class="pz-box pz-tray"><div class="pz-h"><b>🧩 ピースで足す</b><small>押すと下に1つ・長押しで数を変える</small>
      <button class="lnk" data-act="pz-edit">✏️ 直す</button></div>
    <div class="pz-chips">${show.map((p) => `<button class="pz-chip${hasPiece(m, p) ? ' used' : ''}" data-act="pz-add" data-p="${p.i}" data-long="piece" title="${esc(joinAmt(p.name, p.note))}">${esc(p.name)}${p.note ? `<small>${esc(p.note)}</small>` : ''}</button>`).join('')}${more}
      ${ps.length ? '' : '<span class="mn-empty">ピースがありません（「✏️ 直す」で足す）</span>'}</div></div>`;
}
const blankItems = (items) => items.every((it) => !String(it.name || '').trim() && !String(it.note || '').trim());
function putSet(m, t) {
  const before = clone(m.items), was = [m.from_kind, m.from_id], blank = blankItems(m.items);
  m.items = (blank ? [] : m.items).concat(clone(t.items).map((it) => ({ name: it.name, note: it.note || '' })));
  if (blank) { m.from_kind = 'template'; m.from_id = t.id; }
  saveLater('menus', m, 0); document.activeElement?.blur?.(); renderMenus();
  bar(`📦 ${t.name}を入れました（${t.items.length}つ）`, () => { m.items = before; [m.from_kind, m.from_id] = was; saveLater('menus', m, 0); renderMenus(); });
}
function putPiece(m, name) {
  name = String(name || '').trim(); if (!name) return;
  const before = clone(m.items);
  m.items = (blankItems(m.items) ? [] : m.items).concat([{ name: name.slice(0, 120), note: '' }]);
  saveLater('menus', m, 0); document.activeElement?.blur?.(); renderMenus();
  bar(`＋ ${name} を足しました`, () => { m.items = before; saveLater('menus', m, 0); renderMenus(); });
}
// 長押しの小窓（ピース：数を変えて足す／セット：中身を全部見る）
const pz = document.createElement('div');
pz.className = 'rv-ov pz-ov'; pz.hidden = true; document.body.appendChild(pz);
let PZ = null, pzAt = 0;   // pzAt：開いた時刻（performance.now。端末の時計が止まって見えても進む）。長押しの指を離した時のタップ（小窓の外や真ん中のボタンに当たる）で閉じたり押したりしないように
function openPiecePop(m, i) {
  const p = pieceItems()[i]; if (!p) return;
  PZ = { kind: 'piece', menu: m.id, i };
  pz.innerHTML = `<div class="pz-pop glass" role="dialog"><div class="pz-pop-h"><b>${esc(p.name)}</b><button class="ib" data-act="pz-close" title="閉じる">✕</button></div>
    <label class="pz-amt">数・時間<input id="pzAmt" value="${esc(p.note || '')}" placeholder="例：3分×5・200本（なくてもOK）" maxlength="40"></label>
    <div class="pz-quick" id="pzChips">${amtChips(p.note || '')}<small>押すと − ＋ で変えられる</small></div>
    <div class="pz-pop-f"><button class="btn" data-act="pz-put">この数で足す</button><button class="btn sub" data-act="pz-keep">いつもの数にする</button></div></div>`;
  pz.hidden = false; pzAt = performance.now();
}
// 📦 セットの小窓（12/19 本人「1回タップしたらポップアップで中身が見えて、『決定』でその日のメニューに入るように」）
//   m あり＝そのメニューに入れる（空なら置きかえ・項目があれば後ろに足す）／m なし＝この日の新しいメニューにする。どちらも入れたあと「戻す」
function openSetPop(m, id) {
  const t = setList().find((x) => x.id === id); if (!t) return;
  PZ = { kind: 'set', menu: m && m.id, id, isNew: !m };
  const how = m ? (blankItems(m.items) ? `「${esc(m.title || '練習')}」に入ります` : `「${esc(m.title || '練習')}」の後ろ（今の${m.items.length}つのあと）に足します`) : `${dlabel(Day.date)}の新しいメニューになります`;
  pz.innerHTML = `<div class="pz-pop glass pz-setpop" role="dialog" aria-label="セットの中身"><div class="pz-grab" aria-hidden="true"></div>
    <div class="pz-pop-h"><b>📦 ${esc(t.name)}</b><small>${t.items.length}つ</small><button class="ib" data-act="pz-close" title="閉じる">✕</button></div>
    <ol class="pz-list">${t.items.map((it) => `<li>${esc(it.name || '（名前なし）')}${it.note ? `<small>${esc(it.note)}</small>` : ''}</li>`).join('') || '<li>（項目なし）</li>'}</ol>
    <div class="pz-how">${how}</div>
    <div class="pz-pop-f"><button class="btn" data-act="pz-set">✓ ${m ? 'このメニューに入れる' : 'この日のメニューにする'}</button><button class="btn sub" data-act="pz-close">やめる</button>
      <button class="lnk" data-act="pz-open">✏️ 中身を直す</button></div></div>`;
  pz.hidden = false; pzAt = performance.now();
}
// 上から下へのスライドで閉じる（本人の決まり）。中の一覧が上までスクロールしている時だけ
let pzSw = null;
pz.addEventListener('pointerdown', (e) => {
  const pop = e.target.closest('.pz-pop'); if (!pop || e.pointerType === 'mouse' || e.target.closest('input, button')) { pzSw = null; return; }
  const list = e.target.closest('.pz-list'); if (list && list.scrollTop > 0) { pzSw = null; return; }
  pzSw = { y: e.clientY, x: e.clientX, pop, dy: 0 };
});
pz.addEventListener('pointermove', (e) => {
  if (!pzSw) return;
  const dy = e.clientY - pzSw.y;
  if (dy < 0 || Math.abs(e.clientX - pzSw.x) > Math.abs(dy) + 10) { if (dy < -6) { pzSw.pop.style.transform = ''; pzSw = null; } return; }
  pzSw.dy = dy; pzSw.pop.style.transition = 'none'; pzSw.pop.style.transform = `translateY(${dy}px)`;
});
['pointerup', 'pointercancel'].forEach((k) => pz.addEventListener(k, () => {
  if (!pzSw) return; const { pop, dy } = pzSw; pzSw = null;
  pop.style.transition = 'transform .18s'; 
  if (dy > 80) { pop.style.transform = 'translateY(100vh)'; setTimeout(closePz, 160); } else pop.style.transform = '';
}));
const closePz = () => { pz.hidden = true; pz.innerHTML = ''; PZ = null; };
pz.addEventListener('click', (e) => {
  if (performance.now() - pzAt < 450) return;
  if (e.target === pz) return closePz();
  const b = e.target.closest('[data-act]'); if (!b || !PZ) return;
  const act = b.dataset.act, m = Day.menus.find((x) => x.id === PZ.menu);
  if (act === 'pz-close') return closePz();
  if (act === 'pz-put' && m) { const p = pieceItems()[PZ.i]; const amt = $('pzAmt').value; closePz(); if (p) putPiece(m, joinAmt(p.name, amt)); return; }
  if (act === 'pz-keep') {
    const row = ensurePieceRow(), p = row.items.filter((x) => String(x.name || '').trim())[PZ.i], amt = $('pzAmt').value.trim().slice(0, 40);
    if (p) { p.note = amt; saveLater('templates', row, 0); toast(`「${p.name}」のいつもの数を「${amt || 'なし'}」にしました`); }
    closePz(); renderMenus(); return;
  }
  if (act === 'pz-set') {
    const t = setList().find((x) => x.id === PZ.id), isNew = PZ.isNew; closePz(); if (!t) return;
    if (m) return putSet(m, t);
    if (isNew) { const nm = withNextClass(newMenu(Day.date, { items: t.items, from_kind: 'template', from_id: t.id })); addMenu(nm);
      bar(`📦 ${t.name}で${dlabel(nm.date)}のメニューを作りました`, () => { Day.menus = Day.menus.filter((x) => x.id !== nm.id); clearTimeout(timers.get('menus/' + nm.id)?.[0]); timers.delete('menus/' + nm.id); Outbox.del('menus', nm.id).then(() => renderList()); renderMenus(); }); }
    return;
  }
  if (act === 'pz-open') { const t = setList().find((x) => x.id === PZ.id); closePz(); if (t) openTemplate(t); return; }
});
document.addEventListener('keydown', (e) => { if (!pz.hidden && e.key === 'Escape') closePz(); });
// 長押し（0.5秒）。指を動かしたらやめる（スクロール）。長押しのあとの click は捨てる
// 捨てるのは長押しのすぐあと（0.8秒以内）の1回だけ。次に指を置いたら必ず消す（残ると「2回押さないと反応しない」になる）
let lpT = 0, lpFired = 0, lpAt = null;
vMenu.addEventListener('pointerdown', (e) => {
  lpFired = 0; clearTimeout(lpT); lpAt = null;
  const b = e.target.closest('[data-long]'); if (!b || setEdit && b.dataset.long === 'set') return;
  lpAt = { x: e.clientX, y: e.clientY };
  lpT = setTimeout(() => {
    lpFired = performance.now(); const m = menuOf(b); if (!m) return;
    if (b.dataset.long === 'piece') openPiecePop(m, +b.dataset.p); else openSetPop(m, b.dataset.t);
  }, 500);
});
vMenu.addEventListener('pointermove', (e) => { if (lpAt && Math.hypot(e.clientX - lpAt.x, e.clientY - lpAt.y) > 10) { clearTimeout(lpT); lpAt = null; } });
['pointerup', 'pointercancel', 'pointerleave'].forEach((k) => vMenu.addEventListener(k, () => { clearTimeout(lpT); lpAt = null; }));
vMenu.addEventListener('click', (e) => { if (lpFired && performance.now() - lpFired < 800 && e.target.closest('[data-long]')) { lpFired = 0; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
vMenu.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-long]')) e.preventDefault(); });

/* =========================================================
   🔢 数の板（12/10 本人：見本 A「数字を1回押すと小さな板。− ＋ とよく使う数。押したらすぐ反映、外を押せば閉じる」）
   ・メニューの項目・📦 セットの中身・🧩 ピース（直す画面・長押しの小窓）で同じ板
   ・数は名前（ピースはいつもの数）の文字のまま書きかえる。きざみは rules.mjs の stepAmt（本は10・セットは1・時間はキリのいい数だけ）
   ・閉じた時に変わっていれば下に「戻す」（6秒）。開いている間は一覧を描き直さない
   ========================================================= */
const npov = document.createElement('div');
npov.className = 'npov'; npov.hidden = true;
npov.innerHTML = '<div class="npad" role="dialog" aria-label="数を変える"></div>';
document.body.appendChild(npov);
const npad = npov.querySelector('.npad');
let NP = null;   // { ctx, idx, btn, before, picking }
// 押した数のボタン → どの文字を直すか（get・set）。項目は毎回その場で探す（ほかの端末の直しで items が入れかわっても書きこめるように）
function amtCtx(btn) {
  if (btn.closest('#pzChips')) {
    const inp = $('pzAmt'), p = PZ && pieceItems()[PZ.i];
    return { noUndo: true, label: p ? p.name : '数', get: () => inp.value, set: (v) => { inp.value = v; }, after: () => { $('pzChips').innerHTML = amtChips(inp.value) + '<small>押すと − ＋ で変えられる</small>'; } };
  }
  const row = btn.closest('.mi'); if (!row) return null;
  const i = +row.dataset.i;
  if (vMenu.contains(row)) {
    const m = menuOf(row); if (!m || !m.items[i]) return null;
    return { label: () => splitAmt(m.items[i].name).base || '項目', get: () => m.items[i]?.name || '', set: (v) => { if (!m.items[i]) return; m.items[i].name = v; saveLater('menus', m); syncTail(row, v); },
      after: () => { document.activeElement?.blur?.(); renderMenus(); }, menu: m };
  }
  if (tov.contains(row) && TP && TP.kind === 'tpl') {
    const t = TP.row, f = isPieces(t) ? 'note' : 'name';
    return { label: () => (f === 'note' ? t.items[i]?.name : splitAmt(t.items[i]?.name).base) || '項目', get: () => t.items[i]?.[f] || '',
      set: (v) => { if (!t.items[i]) return; t.items[i][f] = v; saveLater('templates', t);
        if (f === 'note') { const h = row.querySelector('input.note'); if (h) h.value = v; showNote(row.querySelector('.note-btn'), v); } else syncTail(row, v); },
      after: () => { renderTplList(); if (TP && TP.row === t) { const sc = tov.querySelector('.rv-body')?.scrollTop || 0; openTemplate(t); const bd = tov.querySelector('.rv-body'); if (bd) bd.scrollTop = sc; } } };
  }
  return null;
}
// 名前の欄（数の前だけ出している）の data-tail を合わせる
function syncTail(row, v) {
  const inp = row.querySelector('input.nm'); if (!inp) return;
  const sp = splitAmt(v);
  if (sp.toks.length && sp.base.trim()) { inp.dataset.tail = v.slice(sp.base.length); if (inp.value !== sp.base) inp.value = sp.base; }
  else { delete inp.dataset.tail; inp.value = v; }
}
const kindName = { cnt: '本数・回数（10 ずつ）', set: 'セット（1 ずつ）', time: '時間' };
function drawPad() {
  const { ctx, idx } = NP, label = typeof ctx.label === 'function' ? ctx.label() : ctx.label;
  if (NP.picking) {
    npad.innerHTML = `<div class="np-h"><b>${esc(label)}</b><span>何を足す？</span></div>
      <div class="np-q np-kinds">${AMT_KINDS.map(([k, nm, ex]) => `<button type="button" data-np="kind" data-k="${k}">${nm}<small>${ex}</small></button>`).join('')}</div>
      <div class="np-f"><button type="button" class="lnk" data-np="close">閉じる</button></div>`;
    return placePad();
  }
  const tok = splitAmt(ctx.get()).toks[idx];
  if (!tok) return closePad();
  const unit = tok.kind === 'time' ? '' : tok.kind === 'set' ? (tok.x ? '' : tok.unit) : tok.unit;
  const q = quickAmt(tok).map((v) => `<button type="button" data-np="set" data-v="${v}" class="${v === tok.val ? 'cur' : ''}">${tok.kind === 'set' && tok.x ? '×' : ''}${amtLabel(tok, v)}</button>`).join('');
  npad.innerHTML = `<div class="np-h"><b>${esc(label)}</b><span>${kindName[tok.kind]}</span></div>
    <div class="np-big"><button type="button" class="np-pm" data-np="dn" aria-label="減らす">−</button><span class="np-v">${tok.kind === 'set' && tok.x ? '×' : ''}${esc(amtLabel(tok))}<small>${esc(unit)}</small></span><button type="button" class="np-pm" data-np="up" aria-label="増やす">＋</button></div>
    <div class="np-q">${q}</div>
    <div class="np-f"><button type="button" class="lnk" data-np="rm">この数を外す</button><button type="button" class="btn sub" data-np="close">閉じる</button></div>`;
  placePad();
}
function placePad() {
  const r = NP.btn.isConnected ? NP.btn.getBoundingClientRect() : NP.rect, W = innerWidth, H = vv ? vv.height : innerHeight;
  NP.rect = r;
  const w = Math.min(330, W - 16); npad.style.width = w + 'px';
  const h = npad.offsetHeight;
  const left = Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2));
  let top = r.bottom + 8; if (top + h > H - 8) top = Math.max(8, r.top - h - 8);
  npad.style.left = left + 'px'; npad.style.top = top + 'px';
}
function openPad(btn) {
  const ctx = amtCtx(btn); if (!ctx) return;
  document.activeElement?.blur?.();
  const add = btn.dataset.amt === 'add';
  NP = { ctx, btn, idx: add ? -1 : +btn.dataset.amt, before: ctx.get(), picking: add };
  npov.hidden = false; drawPad();
}
function applyPad(next) {
  const { ctx } = NP; ctx.set(next);
  const toks = splitAmt(next).toks, t = toks[NP.idx];
  if (t && NP.btn.isConnected) { NP.btn.textContent = t.text.trim(); NP.btn.classList.remove('add'); NP.btn.dataset.amt = String(NP.idx); }
  drawPad();
}
function closePad() {
  if (!NP) { npov.hidden = true; return; }
  const { ctx, before } = NP, now = ctx.get(), label = typeof ctx.label === 'function' ? ctx.label() : ctx.label;
  NP = null; npov.hidden = true; npad.innerHTML = '';
  if (ctx.after) ctx.after();
  if (now !== before && !ctx.noUndo) {   // 長押しの小窓の中は、まだ足していないので「戻す」は出さない
    const tail = splitAmt(now).tail;
    bar(`「${label}」を ${tail || '数なし'} にしました`, () => { ctx.set(before); if (ctx.after) ctx.after(); });
  }
}
npov.addEventListener('click', (e) => {
  if (!NP) return closePad();
  const b = e.target.closest('[data-np]');
  if (!b) { if (!npad.contains(e.target)) closePad(); return; }
  const act = b.dataset.np, cur = NP.ctx.get();
  if (act === 'close') return closePad();
  if (act === 'kind') { const nx = addAmt(cur, b.dataset.k); NP.picking = false; NP.idx = splitAmt(nx).toks.length - 1; return applyPad(nx); }
  const tok = splitAmt(cur).toks[NP.idx]; if (!tok) return closePad();
  if (act === 'rm') { NP.ctx.set(removeAmt(cur, NP.idx)); return closePad(); }
  const v = act === 'up' ? stepAmt(tok, 1) : act === 'dn' ? stepAmt(tok, -1) : +b.dataset.v;
  if (v && v !== tok.val) applyPad(replaceAmt(cur, NP.idx, fmtAmt(tok, v)));
});
document.addEventListener('keydown', (e) => { if (!npov.hidden && e.key === 'Escape') closePad(); });
addEventListener('resize', () => { if (NP) placePad(); });
// 数のボタン：どの画面でも押すと板（ほかの「押す」より先に受ける）
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.amt-ch'); if (!b) return;
  e.preventDefault(); e.stopPropagation(); openPad(b);
}, true);
document.addEventListener('input', (e) => { if (e.target && e.target.id === 'pzAmt') $('pzChips').innerHTML = amtChips(e.target.value) + '<small>押すと − ＋ で変えられる</small>'; });

/* =========================================================
   練習メニューの型（左の一覧。開くと上に重ねて出す）
   ========================================================= */
const tov = document.createElement('div');
tov.className = 'rv-ov'; tov.hidden = true; document.body.appendChild(tov);
let TP = null;           // 開いている型（または昔の記録）
function renderTplList() {
  const box = $('tplList'); if (!box) return;
  box.innerHTML = setList().length ? setList().map((t) => `<button class="pg" data-tpl="${t.id}">📋 ${esc(t.name)}<small>${t.items.length}</small></button>`).join('')
    : '<div class="rv-empty">まだありません</div>';
  if (Day.view === 'menu') renderMenus();
}
function openTemplate(t) {
  TP = { kind: 'tpl', row: t };
  tov.hidden = false; document.body.classList.add('rv-open');
  if (isPieces(t)) {   // 🧩 ピース（12/10）：名前は変えない・消さない。右の欄は「いつもの数」
    tov.innerHTML = `<div class="rv glass">
    <div class="rv-head"><b>🧩 ピースを直す</b><span class="rv-save"></span><button class="ib" data-act="close" title="閉じる">✕</button></div>
    <div class="rv-body">
      <div class="mn-sub"><span class="mn-count">${count(t.items)}</span><span>押すと今日のメニューに1つ入ります。下の欄は「いつもの数」。≡ で並べかえ（前にあるほど先に出る）</span></div>
      <div class="mn-items">${itemsHTML(t.items, { ph: 'いつもの数（例 3分×5・なくてもOK）', nph: 'ピースの名前（例：移動打ち込み）', amt: 'note' })}</div>
      <div class="row"><button class="btn sub" data-act="add-item">＋ ピースを足す</button></div>
    </div>
    <div class="rv-foot"><span></span><button class="btn" data-act="close">閉じる</button></div></div>`;
    if (Outbox.pending('templates', t.id)) setSt('templates', t.id, '📴 端末に保存（つながったら送ります）', 'wait');
    return;
  }
  tov.innerHTML = `<div class="rv glass">
    <div class="rv-head"><b>📦 いつものセット（型）</b><span class="rv-save"></span><button class="ib" data-act="close" title="閉じる">✕</button></div>
    <div class="rv-body">
      <label class="tp-name">セットの名前<input data-k="name" value="${esc(t.name)}" placeholder="例：いつもの火曜" maxlength="60"></label>
      <div class="mn-sub"><span class="mn-count">${count(t.items)}</span><span>メニューの「📦 セットで入れる」で、1回押すだけで丸ごと入ります</span></div>
      <div class="mn-items">${itemsHTML(t.items)}</div>
      <div class="row"><button class="btn sub" data-act="add-item">＋ 足す</button></div>
      <div class="row"><button class="lnk del" data-act="del-tpl">このセットを消す</button></div>
    </div>
    <div class="rv-foot"><button class="btn sub" data-act="tpl-en">🌐 英語にする</button><button class="btn sub" data-act="use-tpl">${Day.date ? dlabel(Day.date) + ' に使う' : 'この日に使う'}</button><button class="btn" data-act="close">閉じる</button></div></div>`;
  if (Outbox.pending('templates', t.id)) setSt('templates', t.id, '📴 端末に保存（つながったら送ります）', 'wait');
}
function closeOv() { flushAll(); tov.hidden = true; tov.innerHTML = ''; TP = null; document.body.classList.remove('rv-open'); }
tov.addEventListener('input', (e) => {
  if (!TP || TP.kind !== 'tpl') return;
  const t = TP.row, el = e.target;
  if (el.dataset.k === 'name') t.name = el.value;
  else if (!itemInput(t.items, el)) return;
  refreshCount(tov, t.items);
  saveLater('templates', t);
  if (el.dataset.k === 'name') renderTplList();
});
tov.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if (!b || !TP) return;
  const act = b.dataset.act;
  if (TP.kind === 'setname') return snAct(act, b);
  if (TP.kind === 'move') return mvAct(act, b);
  if (TP.kind === 'en') return enAct(act, b);
  if (act === 'close') return closeOv();
  if (TP.kind === 'arc') return arcAct(act);
  const t = TP.row;
  if (act === 'del-tpl' && !isPieces(t)) {
    if (!sure(b, '本当に消す？（もう一度押す）')) return;
    setEdit = false;
    Day.templates = Day.templates.filter((x) => x !== t); clearTimeout(timers.get('templates/' + t.id)?.[0]); timers.delete('templates/' + t.id);
    Outbox.del('templates', t.id); closeOv(); renderTplList(); toast('セットを消しました'); return;
  }
  if (act === 'tpl-en' && !isPieces(t)) return openEn('tpl', t);
  if (act === 'use-tpl' && !isPieces(t)) { closeOv(); show('menu'); addMenu(newMenu(Day.date, { items: t.items, from_kind: 'template', from_id: t.id })); toast(`「${t.name}」を${dlabel(Day.date)}のメニューに入れました`); return; }
  const ri = +(b.closest('.mi')?.dataset.i ?? -1), gone = act === 'rm' ? t.items[ri] : null, before = gone ? clone(t.items) : null;
  if (!itemAct(t.items, act, ri)) return;
  if (gone) bar(`「${String(gone.name || '').trim() || '名前なし'}」を外しました`, () => {   // 外したら下に「戻す」（12/10）
    t.items = before; saveLater('templates', t, 0); renderTplList(); if (TP && TP.row === t) openTemplate(t);
  });
  saveLater('templates', t); renderTplList();
  const sc = tov.querySelector('.rv-body').scrollTop; openTemplate(t); tov.querySelector('.rv-body').scrollTop = sc;
  if (act === 'add-item') tov.querySelector('.mi:last-child .nm')?.focus();
});
dragSort(tov, (row, from, to) => {   // 練習メニューの型の項目も同じようにつかんで動かせる
  if (!TP || TP.kind === 'arc') return;
  const t = TP.row; itemMove(t.items, from, to); saveLater('templates', t); renderTplList();
  const sc = tov.querySelector('.rv-body').scrollTop; openTemplate(t); tov.querySelector('.rv-body').scrollTop = sc;
});
$('tplList').addEventListener('click', (e) => { const b = e.target.closest('[data-tpl]'); if (!b) return; closeSide(); const t = Day.templates.find((x) => x.id === b.dataset.tpl); if (t) openTemplate(t); });
$('tplNew').addEventListener('click', () => {
  closeSide();
  const now = isoNow(), t = { id: tplId(), name: '新しいセット', items: [{ name: '', note: '' }], sort: Day.templates.length, created_at: now, updated_at: now };
  Day.templates.push(t); renderTplList(); saveLater('templates', t, 0); openTemplate(t);
  setTimeout(() => { const i = tov.querySelector('[data-k=name]'); if (i) { i.focus(); i.select(); } }, 30);
});

/* =========================================================
   🌐 英語にする（12/19 本人「日誌のメニューを英語にして誰かに送りたい」→ 7:10「英語を自分で直してから、画像やテキストを送りたい」
                → 7:11「柔道ノートと同じような機能だね」：柔道ノートのコーチ返信と同じ訳し方・同じ画面の形・同じ言葉にそろえる）
   ・柔道ノートと同じところ：
       ボタン「🌐 英語にする」→「AIが考え中…」→ 英語の欄「英語（届く文・直せる）」＋「日本語に戻すと（意味のずれの確認）」の灰色の箱＋⚠ の黄色い帯
       送る前に「送る前の確認」：「届く英語」（緑の箱）と「日本語訳（確認用・AI）」（灰色の箱）を縦に並べる。「戻って直す」／送る
       英語を直していたら、確認のときに初めて日本語に訳し直す（「AIが訳しています…」・失敗しても送れる）
       送ったあと、AI の訳と直した英語が違えば「訳し方のくせ」を覚える（柔道ノートと同じ tr_habits。どちらの訳にも効く）
       訳の決まり（RULES）・くせの部品（habits.ts）は柔道ノートと同じもの（jr-en 関数。menu-en.mjs）
   ・日誌だけのところ：メニューの行ごとに日本語と英語を並べる／送り方は「📋 テキストで送る」か「🖼 画像で送る」（縦長のカード・確認の中にプレビュー）
     画像はいつも直したあとの英語で作る／直した英語はそのメニュー（セット）の en に残す（次に開いたとき・ほかの端末でも出る）
   ・アプリからだれかに送ることはしない（コピーか共有メニューで本人が選ぶ）。名前らしい言葉があると「⚠ 名前が入っています」・送るのは2回押し
   ・書きかけは打つたびに残す（メニューの en と、端末の jr:draft:en。窓を開いたままアプリが落ちても、開き直すと続きから）
   ========================================================= */
const EN_KEY = 'jr:draft:en';
const enStore = () => { try { const j = JSON.parse(localStorage.getItem(EN_KEY) || 'null'); return j && j.d ? j : { open: null, d: {} }; } catch { return { open: null, d: {} }; } };
const enKeep = (st) => {
  const ks = Object.keys(st.d).sort((a, b) => (st.d[b].at || 0) - (st.d[a].at || 0));
  for (const k of ks.slice(12)) delete st.d[k];
  try { localStorage.setItem(EN_KEY, JSON.stringify(st)); } catch {}
};
const enSig = (src) => JSON.stringify([src.title, src.items.map((it) => [it.name, it.note])]);
const sameTx = (a, b) => String(a || '').replace(/\s+/g, ' ').trim() === String(b || '').replace(/\s+/g, ' ').trim();   // 柔道ノートの sameText と同じ
const cl = (x) => (x ? JSON.parse(JSON.stringify(x)) : null);
let EN = null;
function enSrc(kind, row) {
  const items = (row.items || []).map((it) => ({ name: String(it.name || '').trim(), note: String(it.note || '').trim() })).filter((it) => it.name || it.note);
  return { kind, id: row.id, key: kind + '/' + row.id, date: kind === 'menu' ? row.date : '', title: kind === 'menu' ? String(row.title || '').trim() : String(row.name || '').trim(), items };
}
const enRow = () => EN && (EN.src.kind === 'menu' ? Day.menus.find((m) => m.id === EN.src.id) : Day.templates.find((t) => t.id === EN.src.id));
function openEn(kind, row) {
  flushAll();
  const src = enSrc(kind, row);
  if (!src.items.length) { toast('メニューに項目がありません'); return; }
  const n = src.items.length, ok = (x) => x && Array.isArray(x.items) && x.items.length === n;
  const st = enStore(), dr = st.d[src.key];
  const saved = ok(row.en) ? row.en : null, draft = dr && ok(dr.en) ? dr : null;
  // 端末の書きかけが新しければそちら、なければメニューに残した英語
  const use = draft && (!saved || (draft.at || 0) > Date.parse(saved.at || 0)) ? { ...draft.en, intro: draft.intro || '', sig: draft.sig, ai: draft.ai, back: draft.back, note: draft.note, learned: draft.learned } : saved;
  EN = { src, en: use ? { title: use.title, items: cl(use.items) } : null, intro: use ? use.intro || '' : '',
    ai: use && ok(use.ai) ? cl(use.ai) : null, back: use && ok(use.back) ? cl(use.back) : null, note: use ? use.note || '' : '', learned: use ? use.learned || '' : '',
    kept: !!use, stale: !!(use && use.sig !== enSig(src)), busy: false, err: '', t0: 0, view: 'edit', send: 'text', img: null, cf: null, backCache: {} };
  st.open = src.key; enKeep(st);
  TP = { kind: 'en' };
  tov.hidden = false; document.body.classList.add('rv-open');
  if (EN.en) enRender(); else enTranslate();
}
const enEdited = () => !!(EN && EN.en && EN.ai && !sameTx(composeEn(EN.en), composeEn(EN.ai)));
// 直した英語を残す：端末（すぐ）＋メニュー・セットの en（保存の決まりどおり少しまとめて送る）
function enSave() {
  if (!EN || !EN.en) return;
  const en = { title: EN.en.title, items: cl(EN.en.items), intro: EN.intro, sig: enSig(EN.src), at: new Date().toISOString(), ai: cl(EN.ai), back: cl(EN.back), note: EN.note, learned: EN.learned };
  const st = enStore(); st.d[EN.src.key] = { en: { title: en.title, items: en.items }, intro: en.intro, sig: en.sig, ai: en.ai, back: en.back, note: en.note, learned: en.learned, at: Date.now() }; st.open = EN.src.key; enKeep(st);
  const row = enRow(); if (!row) return;
  row.en = en; saveLater(EN.src.kind === 'menu' ? 'menus' : 'templates', row, 800);
}
// AI に送る前に、名前らしい言葉（柔道ノートの選手名の一覧もふくむ）を 〇〇 に伏せる（関数の中でももう一度伏せる）
function enMasked(src) {
  const hits = findNameLike([src.title, ...src.items.map((it) => it.name + '\n' + it.note)].join('\n')).sort((a, b) => b.length - a.length);
  const m = (t) => hits.reduce((x, h) => x.split(h).join(/(さん|くん|君|ちゃん|選手)$/.test(h) ? '〇〇' + h.match(/(さん|くん|君|ちゃん|選手)$/)[0] : '〇〇'), String(t || ''));
  return { title: m(src.title), items: src.items.map((it) => ({ name: m(it.name), note: m(it.note) })), date: src.date };
}
const enApi = (body, ms = 95000) => Promise.race([
  JR.fetch('api/menu-en', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
let enTick = 0;
function enClock(my, sel) {
  clearInterval(enTick);
  enTick = setInterval(() => { const s = tov.querySelector(sel); if (s && EN === my) s.textContent = Math.round((Date.now() - my.t0) / 1000) + '秒'; else clearInterval(enTick); }, 1000);
}
async function enTranslate() {
  const my = EN; if (!my) return;
  my.busy = true; my.err = ''; my.t0 = Date.now(); my.view = 'edit'; enRender(); enClock(my, '.en-busy b');
  try {
    const r = await enApi(enMasked(my.src));
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !Array.isArray(j.items) || j.items.length !== my.src.items.length) throw new Error(j.error || String(r.status));
    my.en = { title: String(j.title || ''), items: j.items.map((it) => ({ name: String(it.name || ''), note: String(it.note || '') })) };
    my.ai = cl(my.en); my.back = j.back && Array.isArray(j.back.items) ? cl(j.back) : null; my.note = String(j.note || '');
    my.kept = false; my.stale = false; my.learned = ''; my.backCache = {};
  } catch (e) {
    const m = String(e.message || e);
    my.err = /fetch|network|offline|load failed/i.test(m) ? 'つながらないので英語にできませんでした。電波を確かめて「🌐 英語にし直す」を押してください'
      : m === 'timeout' ? '時間がかかりすぎたのでやめました。「🌐 英語にし直す」でもう一度'
      : m === 'login' || m === '401' ? 'ログインが切れています。入り直してからもう一度'
      : '英語にできませんでした。「🌐 英語にし直す」でもう一度';
  }
  my.busy = false; clearInterval(enTick);
  if (EN === my) { if (!my.err) enSave(); enRender(); }
}
const enText = () => (EN && EN.en ? composeEn({ ...EN.en, date: EN.src.date, intro: EN.intro }) : '');
function enNames() {
  if (!EN || !EN.en) return [];
  const ja = [EN.src.title, ...EN.src.items.map((it) => it.name + ' ' + it.note)].join('\n');
  const hits = new Set([...findNameLike(ja), ...findNameLike(enText())]);
  if (/\[name\]|〇〇/.test(enText())) hits.add('[name]（名前を伏せた所）');
  return [...hits];
}
function enWarn() {
  const w = tov.querySelector('.en-warn'); if (!w) return;
  const hits = enNames();
  w.innerHTML = hits.length ? `⚠ 名前が入っています：${hits.map(esc).join('・')}<small>送る前に直すか、イニシャルにしてください</small>` : '';
  const p = tov.querySelector('.en-prev'); if (p) p.textContent = enText();
}
const enHead = (t) => `<div class="rv-head"><b>${t}</b><small class="en-what">${EN.src.kind === 'menu' ? dlabel(EN.src.date) + 'のメニュー' : '📦 セット'}</small><button class="ib" data-act="close" title="閉じる">✕</button></div>`;
function enRender() {
  const s = EN; if (!s) return;
  if (s.view === 'cf') return enRenderCf();
  const busy = s.busy ? `<div class="en-busy">AIが考え中…（<b>0秒</b>）</div>` : '';
  const err = s.err ? `<div class="en-err">${esc(s.err)}</div>` : '';
  const kept = s.kept && !s.busy ? `<div class="mv-note">✏️ 前に直した英語です（このメニューに残してあります）。英訳し直すときは「🌐 英語にし直す」</div>` : '';
  const stale = s.stale && !s.busy ? '<div class="mv-note en-stale">日本語のメニューが、英語にしたあとで変わっています。「🌐 英語にし直す」で合わせられます</div>' : '';
  const e = s.en;
  const rows = e ? `<div class="r-lbl"><span>英語（届く文・直せる）</span><span>AI（Claude）</span></div>
    <div class="en-grid">
      <div class="en-ja"><small>題</small>${esc(s.src.title || '練習')}</div><div class="en-in"><input data-en="title" value="${esc(e.title)}" maxlength="120" lang="en" autocapitalize="sentences"></div>
      ${s.src.items.map((it, i) => `<div class="en-ja"><small>${i + 1}</small>${esc(it.name)}${it.note ? `<em>${esc(it.note)}</em>` : ''}</div>
        <div class="en-in"><input data-en="name" data-i="${i}" value="${esc(e.items[i].name)}" lang="en" autocapitalize="sentences">${it.note || e.items[i].note ? `<input class="en-note" data-en="note" data-i="${i}" value="${esc(e.items[i].note)}" lang="en" placeholder="note">` : ''}</div>`).join('')}
    </div>
    <label class="tp-name en-intro">はじめのひとこと（英語・なくてもOK）<input data-en="intro" value="${esc(s.intro)}" placeholder="例：Here is the menu for Friday." lang="en" maxlength="200"></label>
    ${s.back ? `<div class="r-lbl"><span>日本語に戻すと（意味のずれの確認）</span></div><div class="r-back">${esc(composeJa(s.back))}</div>` : ''}
    ${s.note ? `<div class="r-warn">⚠ ${esc(s.note)}</div>` : ''}` : '';
  const off = e && !s.busy ? '' : ' disabled';
  tov.innerHTML = `<div class="rv glass en">${enHead('🌐 英語にする')}<div class="rv-body">${busy}${err}${kept}${stale}${rows}
      <div class="en-warn" aria-live="polite"></div>
      <div class="r-tools"><button class="btn sub" data-act="en-redo"${s.busy ? ' disabled' : ''}>🌐 英語にし直す</button></div>
      <p class="sn-help">アプリからはだれにも送りません。送る前に確認が出て、コピーか共有で送り先を自分で選びます。直した英語は自動で残ります</p></div>
    <div class="rv-foot en-foot"><button class="btn sub" data-act="en-cf" data-send="text"${off}>📋 テキストで送る</button><button class="btn" data-act="en-cf" data-send="img"${off}>🖼 画像で送る</button></div></div>`;
  enWarn();
}
// 送る前の確認（柔道ノートの「送信前の確認」と同じ形：届く英語 → 日本語訳（確認用・AI）→ 戻って直す／送る）
function enRenderCf() {
  const s = EN, c = s.cf || {};
  const en = s.send === 'img' && s.img ? `<div class="cf-box en en-imgbox"><img class="en-img" alt="英語のメニューの画像" src="${s.img.url}"></div>` : `<pre class="cf-box en en-prev"></pre>`;
  const ja = c.busy ? '<div class="cf-box en-cf-busy">AIが訳しています…</div>' : c.err ? `<div class="cf-box en-cf-err">${esc(c.err)}</div>` : `<div class="cf-box en-cf-ja">${esc(c.ja || '')}</div>`;
  const btn = s.send === 'img'
    ? '<button class="btn sub" data-act="en-save-img">💾 画像を保存</button><button class="btn" data-act="en-img-share">📤 共有する ➤</button>'
    : '<button class="btn sub" data-act="en-copy">📋 コピー</button><button class="btn" data-act="en-share">📤 共有する ➤</button>';
  tov.innerHTML = `<div class="rv glass en cf">${enHead('送る前の確認')}<div class="rv-body">
      <div class="r-lbl"><span>届く英語${s.send === 'img' ? '（画像）' : ''}</span></div>${en}
      <div class="r-lbl"><span>日本語訳（確認用・AI）</span></div>${ja}
      <div class="en-warn" aria-live="polite"></div>
      <p class="sn-help">${s.send === 'img' ? '「📤 共有する」で LINE・メッセージ・メールなどを自分で選びます。共有が出ないときは、画像を長押しして保存・共有できます' : '「📤 共有する」で LINE・メッセージ・メールなどを自分で選びます'}</p></div>
    <div class="rv-foot en-foot"><button class="btn sub" data-act="en-back">戻って直す</button>${btn}</div></div>`;
  enWarn();
}
// 確認の日本語訳：AI の訳のまま（直していない・ひとことなし）なら手元の訳をすぐ出す。直していれば、ここで初めて訳す（柔道ノートと同じ）
async function enCfJa() {
  const my = EN, text = enText();
  my.cf = { busy: false, err: '', ja: '' };
  if (!enEdited() && !String(my.intro || '').trim() && my.back) { my.cf.ja = composeJa(my.back); return; }
  if (my.backCache[text]) { my.cf.ja = my.backCache[text]; return; }
  my.cf.busy = true; enRender();
  try {
    const r = await enApi({ mode: 'back', title: my.en.title, intro: my.intro, items: my.en.items }, 60000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.ja || !Array.isArray(j.ja.items)) throw new Error(j.error || String(r.status));
    my.cf.ja = my.backCache[text] = composeJa(j.ja);
  } catch { my.cf.err = '訳を出せませんでした（送ることはできます）'; }
  my.cf.busy = false;
  if (EN === my && my.view === 'cf') enRender();
}
// 送れたあと：AI の訳と送った英語が違えば「訳し方のくせ」を覚える（1つの文で1回だけ・答えは待たない。柔道ノートの habitsLearn と同じ）
function enLearn() {
  const my = EN; if (!my || !my.ai || !my.en) return;
  const ai = composeEn(my.ai), sent = composeEn(my.en);
  if (sameTx(ai, sent) || sameTx(my.learned, sent)) return;
  my.learned = sent; enSave();
  enApi({ mode: 'learn', ja: composeJa(my.src), ai_en: ai, sent_en: sent }, 60000).then((r) => r.json()).then((j) => { if (j && j.learned > 0) toast(`📚 訳し方のくせを覚えました（${j.learned}）`); }).catch((e) => console.warn('learn', e));
}
tov.addEventListener('input', (e) => {
  if (!TP || TP.kind !== 'en' || !EN || !EN.en) return;
  const el = e.target, k = el.dataset.en; if (!k) return;
  if (k === 'title') EN.en.title = el.value;
  else if (k === 'intro') EN.intro = el.value;
  else { const it = EN.en.items[+el.dataset.i]; if (!it) return; it[k] = el.value; }
  EN.img = null; enSave(); enWarn();
});

/* ---------- 🖼 画像（縦長のカード・幅 1080。iPhone で受け取って読みやすい大きさ） ---------- */
const CARD_FONT = '-apple-system, "SF Pro Text", "Helvetica Neue", "Hiragino Sans", Arial, sans-serif';
function wrapLines(ctx, text, maxW) {
  const out = [];
  for (const para of String(text || '').split('\n')) {
    const words = para.split(/(\s+)/); let line = '';
    for (const w of words) {
      const t = line + w;
      if (ctx.measureText(t).width <= maxW || !line.trim()) { line = t; continue; }
      out.push(line.trim()); line = w.trimStart();
    }
    // 1語が長すぎる時は文字で折る
    while (ctx.measureText(line).width > maxW) { let i = line.length; while (i > 1 && ctx.measureText(line.slice(0, i)).width > maxW) i--; out.push(line.slice(0, i)); line = line.slice(i); }
    if (line.trim() || !out.length) out.push(line.trim());
  }
  return out;
}
function enCard({ title, items, date, intro }) {
  const W = 1080, P = 72, inner = W - P * 2, numW = 72;
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px ${CARD_FONT}`;
  // 先に高さを測る
  x.font = font(800, 64); const tl = wrapLines(x, title || 'Practice', inner);
  x.font = font(500, 38); const il = intro ? wrapLines(x, intro, inner) : [];
  const rows = items.filter((it) => String(it.name || '').trim() || String(it.note || '').trim()).map((it) => {
    x.font = font(700, 44); const nl = wrapLines(x, it.name, inner - numW - 18);
    x.font = font(400, 34); const ol = it.note ? wrapLines(x, it.note, inner - numW - 18) : [];
    return { nl, ol, h: Math.max(64, nl.length * 56 + ol.length * 44 + (ol.length ? 8 : 0)) + 40 };
  });
  const headH = 80 + 34 + 20 + tl.length * 76 + (date ? 54 : 0) + 56;
  const introH = il.length ? il.length * 52 + 68 : 0;
  const H = Math.max(1350, headH + introH + 36 + rows.reduce((a, r) => a + r.h, 0) + 60 + 56);   // 短いメニューでも縦長（4:5）
  c.width = W; c.height = H;
  x.fillStyle = '#ffffff'; x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, W, headH); g.addColorStop(0, '#3552d4'); g.addColorStop(1, '#7b5cf0');
  x.fillStyle = g; x.fillRect(0, 0, W, headH);
  x.textBaseline = 'top'; x.fillStyle = 'rgba(255,255,255,.85)'; x.font = font(800, 30);
  x.fillText('PRACTICE MENU', P, 80);
  let y = 80 + 34 + 20; x.fillStyle = '#fff'; x.font = font(800, 64);
  for (const l of tl) { x.fillText(l, P, y); y += 76; }
  if (date) { x.font = font(600, 38); x.fillStyle = 'rgba(255,255,255,.9)'; x.fillText(enDate(date), P, y + 8); }
  y = headH + 40;
  if (il.length) { x.fillStyle = '#333'; x.font = font(500, 38); for (const l of il) { x.fillText(l, P, y); y += 52; } y += 28; }
  rows.forEach((r, i) => {
    x.fillStyle = '#3552d4'; x.beginPath(); x.arc(P + 30, y + 30, 30, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#fff'; x.font = font(800, 30); x.textAlign = 'center'; x.fillText(String(i + 1), P + 30, y + 14); x.textAlign = 'left';
    let yy = y + 2; x.fillStyle = '#14161f'; x.font = font(700, 44);
    for (const l of r.nl) { x.fillText(l, P + numW + 18, yy); yy += 56; }
    if (r.ol.length) { yy += 8; x.fillStyle = '#5b6070'; x.font = font(400, 34); for (const l of r.ol) { x.fillText(l, P + numW + 18, yy); yy += 44; } }
    y += r.h;
    if (i < rows.length - 1) { x.fillStyle = '#e6e8f0'; x.fillRect(P + numW + 18, y - 22, inner - numW - 18, 2); }
  });
  x.fillStyle = '#9aa0b0'; x.font = font(600, 26); x.fillText('🥋 Judo practice', P, H - 56 - 26);
  return c;
}
async function enMakeImg() {
  const c = enCard({ ...EN.en, date: EN.src.date, intro: EN.intro });
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  if (EN.img && EN.img.url) URL.revokeObjectURL(EN.img.url);
  const name = `menu-${EN.src.date || 'set'}.png`;
  EN.img = { blob, url: URL.createObjectURL(blob), file: new File([blob], name, { type: 'image/png' }), name, text: enText(), w: c.width, h: c.height };
}
async function enCopy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch {}
  ta.remove(); return ok;
}
async function enAct(act, b) {
  if (act === 'close') { const st = enStore(); st.open = null; enKeep(st); if (EN && EN.img) URL.revokeObjectURL(EN.img.url); EN = null; clearInterval(enTick); closeOv(); return; }
  if (!EN) return;
  if (act === 'en-redo') {
    if (EN.busy) return;
    if ((enEdited() || EN.kept) && !sure(b, '直した分が消えます。もう一度')) return;
    return enTranslate();
  }
  if (act === 'en-back') { EN.view = 'edit'; enRender(); return; }
  if (!EN.en) return;
  if (act === 'en-cf') {   // 送る前の確認へ。画像はいつも直したあとの英語で作り直す
    flushAll(); EN.send = b.dataset.send === 'img' ? 'img' : 'text';
    if (EN.send === 'img') await enMakeImg();
    EN.view = 'cf'; enCfJa(); enRender(); return;
  }
  if (['en-copy', 'en-share', 'en-img-share', 'en-save-img'].includes(act) && enNames().length && !sure(b, '名前あり。もう一度で送る')) return;
  const shared = (msg) => { toast(msg); enLearn(); };
  if (act === 'en-img-share') {
    const f = EN.img && EN.img.file; if (!f) return;
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      try { await navigator.share({ files: [f] }); shared('共有しました（送ったかどうかは、選んだアプリで確かめてください）'); } catch (e) { if (e && e.name !== 'AbortError') toast('共有できませんでした。画像を長押しして保存・共有してください'); }
    } else toast('この画面では画像の共有が使えません。「💾 画像を保存」か、画像を長押ししてください');
    return;
  }
  if (act === 'en-save-img') {
    const a = document.createElement('a'); a.href = EN.img.url; a.download = EN.img.name; document.body.appendChild(a); a.click(); a.remove();
    shared('画像を保存しました（iPhone は画像を長押し →「写真に保存」でも）'); return;
  }
  const text = enText();
  if (act === 'en-share' && navigator.share) {
    try { await navigator.share({ text }); shared('共有しました（送ったかどうかは、選んだアプリで確かめてください）'); } catch (e) { if (e && e.name !== 'AbortError') { const ok = await enCopy(text); toast(ok ? '共有できなかったので、コピーしました' : '共有できませんでした'); if (ok) enLearn(); } }
    return;
  }
  if (act === 'en-copy' || act === 'en-share') {
    const ok = await enCopy(text);
    if (ok) shared(act === 'en-share' ? 'この画面では共有が使えないので、コピーしました。送りたいアプリに貼りつけてください' : 'コピーしました。送りたいアプリに貼りつけてください');
    else toast('コピーできませんでした（届く英語を長押しで選んでコピー）');
  }
}
window.JournalEN = { text: () => enText(), imgText: () => (EN && EN.img ? EN.img.text : null) };   // 確かめ（tools/check-en.mjs）用
// 柔道アプリの 📦 セットの小窓の「✏️ 中身を直す」から呼ぶ（12/19）
window.JournalOpenTpl = (id) => { const t = Day.templates.find((x) => x.id === id); if (t) { closeSide(); openTemplate(t); } return !!t; };
// 柔道アプリの「☀️ きょう」のメニューの「🌐 英語にする」から呼ぶ（12/19 本人「英語で送るときの英文を編集できるようにしてほしい」：きょうのメニューにボタンがなく見つからなかった）
window.JournalOpenEn = async (d, id) => {
  closeSide(); if (state.date !== d) await openDate(d);
  await Day.loading; show('menu');
  const m = Day.menus.find((x) => x.id === id); if (m) openEn('menu', m);
  return !!m;
};
// 開き直したとき：英語の窓を開いていたら続きから出す
function enRestore() {
  const st = enStore(); if (!st.open || (TP && !tov.hidden)) return;
  const [kind, id] = [st.open.slice(0, st.open.indexOf('/')), st.open.slice(st.open.indexOf('/') + 1)];
  const row = kind === 'menu' ? Day.menus.find((m) => m.id === id) : kind === 'tpl' ? Day.templates.find((t) => t.id === id) : null;
  if (row) { if (kind === 'menu') show('menu'); openEn(kind, row); }
}

/* =========================================================
   📦 セットとして保存：先に名前を入れる（12/19 本人「セットとして保存するときは名前をつけて保存できるようにしたい」）
   ・前は押すとすぐ自動の名前（題か「◯/◯のメニュー」）で保存して、型の窓を開くだけだった
   ・いまは名前の欄を出す（自動の名前を初めから入れておく・直せる）→「この名前で保存」で保存。保存したあと「戻す」あり
   ・書きかけは打つたびに端末に残す（jr:draft:setname）。アプリが閉じても、その日を開き直すと続きから。
     名前を変えたまま「やめる」は2回押し（書きかけを捨てる）
   ・あとから名前を変える：左の「📦 いつものセット」→ そのセット（または長押し → ✏️ 中身を直す）の「セットの名前」
   ========================================================= */
const SN_KEY = 'jr:draft:setname';
const snAuto = (m) => (m.title && m.title !== '練習' ? m.title : `${dlabel(m.date)}のメニュー`).slice(0, 60);
const snDraft = () => { try { return JSON.parse(localStorage.getItem(SN_KEY) || 'null'); } catch { return null; } };
const snKeep = (d) => { try { if (d) localStorage.setItem(SN_KEY, JSON.stringify(d)); else localStorage.removeItem(SN_KEY); } catch {} };
function openSetName(m, restored) {
  flushAll();
  const dr = snDraft(), auto = snAuto(m);
  const name = restored || (dr && dr.menu_id === m.id ? dr.name : auto);
  TP = { kind: 'setname', row: m, auto };
  snKeep({ menu_id: m.id, date: m.date, name, at: Date.now() });
  tov.hidden = false; document.body.classList.add('rv-open');
  const names = m.items.map((it) => String(it.name || '').trim()).filter(Boolean);
  tov.innerHTML = `<div class="rv glass sn">
    <div class="rv-head"><b>📦 セットとして保存</b><button class="ib" data-act="close" title="やめる">✕</button></div>
    <div class="rv-body">
      <label class="tp-name">セットの名前<input data-sn="name" value="${esc(name)}" placeholder="例：いつもの火曜・U12 の基本" maxlength="60" enterkeyhint="done"></label>
      <div class="sn-warn" aria-live="polite"></div>
      <div class="mn-sub"><span class="mn-count">${count(m.items)}</span><span>${esc(names.slice(0, 4).join('・'))}${names.length > 4 ? ' …' : ''}</span></div>
      <p class="sn-help">名前はあとからでも変えられます（左の「📦 いつものセット」→ そのセットを押す）</p>
    </div>
    <div class="rv-foot"><button class="btn sub" data-act="close">やめる</button><button class="btn" data-act="sn-save">💾 この名前で保存</button></div></div>`;
  snCheck();
  setTimeout(() => { const i = tov.querySelector('[data-sn=name]'); if (i) { i.focus(); if (!restored) i.select(); } }, 30);
}
function snCheck() {
  const i = tov.querySelector('[data-sn=name]'), w = tov.querySelector('.sn-warn'), sv = tov.querySelector('[data-act=sn-save]'); if (!i) return;
  const v = i.value.trim();
  sv.disabled = !v;
  w.textContent = !v ? '名前を入れてください' : setList().some((t) => String(t.name).trim() === v) ? '同じ名前のセットがもうあります（このまま保存すると2つになります）' : '';
}
// その日を開いたとき、書きかけの名前が残っていれば続きから出す
function snRestore() {
  const dr = snDraft(); if (!dr || (TP && !tov.hidden)) return;
  if (Date.now() - (dr.at || 0) > 7 * 864e5) return snKeep(null);   // 1週間より前の書きかけは捨てる
  const m = Day.menus.find((x) => x.id === dr.menu_id);
  if (m) { show('menu'); openSetName(m, dr.name); }   // 後ろはメニューの画面（保存したあと、そのメニューが見えるように）
}
function snAct(act, b) {
  const m = TP.row, i = tov.querySelector('[data-sn=name]'), v = i ? i.value.trim() : '';
  if (act === 'close') {
    if (v && v !== TP.auto && !sure(b, '書きかけを捨てる？（もう一度押す）')) return;
    snKeep(null); closeOv(); return;
  }
  if (act !== 'sn-save' || !v) return;
  const now = isoNow();
  const t = { id: tplId(), name: v.slice(0, 60), items: clone(m.items).map((it) => ({ ...it })), sort: Day.templates.length, created_at: now, updated_at: now };
  Day.templates.push(t); renderTplList(); saveLater('templates', t, 0);
  snKeep(null); closeOv(); renderMenus();
  bar(`「${t.name}」をセットとして保存しました`, () => {
    Day.templates = Day.templates.filter((x) => x !== t); clearTimeout(timers.get('templates/' + t.id)?.[0]); timers.delete('templates/' + t.id);
    Outbox.del('templates', t.id); renderTplList(); renderMenus();
  }, 8000);
}
tov.addEventListener('input', (e) => {
  if (!TP || TP.kind !== 'setname' || e.target.dataset.sn !== 'name') return;
  snKeep({ menu_id: TP.row.id, date: TP.row.date, name: e.target.value, at: Date.now() }); snCheck();
});
tov.addEventListener('keydown', (e) => {
  if (TP && TP.kind === 'setname' && e.key === 'Enter' && !e.isComposing && e.target.dataset.sn === 'name') { e.preventDefault(); tov.querySelector('[data-act=sn-save]')?.click(); }
});

/* =========================================================
   📅 別の日へ移す（12/19 本人「メニューを違う日に書いてしまった。正しい日に直したい」）
   ・その日のメニューの下の「📅 別の日へ移す」→ 日を選ぶ・何を移すか選ぶ（メニュー1つずつ・練習のあと）→「◯/◯ → ◯/◯ に移します」で確かめる
   ・移す先に中身があるとき（項目のあるメニュー・練習のあと）は上書きしない：
       つなげる＝両方残す（同じ種類の練習のあとは、1つの文につなげる）／入れかえる＝先の日の分を元の日へ／やめる
   ・移す先の「予定から入った空のメニュー」（項目なし）は中身とみなさず、そこへ項目を入れる（同じ練習が2つ並ばないように）
   ・移したら移した先の日を開く。下の「戻す」（20秒）で全部まとめて元どおり。柔道アプリの中なら ↶ でも戻せる
   ・予定から入ったメニュー（from_kind='calendar'）を移すときは from_kind='' にする（本部の予定合わせが題・時刻を戻さないように。id はそのまま＝元の日に作り直されない）
   ・手書きのページ・文字のメモは移さない（その日のまま）
   ========================================================= */
const hasItems = (m) => (m.items || []).some((it) => String(it.name || '').trim() || String(it.note || '').trim());
const reflText = (r) => String(r.said || '').trim() || (r.points || []).some((p) => String(p.text || '').trim());
const md = (d) => { const x = parseD(d); return `${x.getMonth() + 1}/${x.getDate()}`; };
const ABOUT = { class: '🧒 生徒・メニュー', self: '🥋 自分の稽古' };
let MV = null;
async function openMove() {
  flushAll();
  const src = Day.date;
  const refl = (await Outbox.list('reflections', 'api/reflections?date=' + src, (b) => b.date === src)).filter(reflText);
  MV = { src, to: '', menus: new Set(Day.menus.map((m) => m.id)), refl: refl.length > 0, srcRefl: refl, step: 'pick', dst: null };
  TP = { kind: 'move' };
  tov.hidden = false; document.body.classList.add('rv-open');
  mvRender();
}
const addDays = (d, n) => { const x = parseD(d); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const mvOk = () => /^\d{4}-\d{2}-\d{2}$/.test(MV.to) && MV.to !== MV.src && (MV.menus.size || MV.refl);
function mvRender() {
  const s = MV, head = `<div class="rv-head"><b>📅 別の日へ移す</b><button class="ib" data-act="close" title="やめる">✕</button></div>`;
  if (s.step === 'pick') {
    const ms = Day.menus.map((m) => `<label class="mv-ck"><input type="checkbox" data-mv="menu" value="${m.id}"${s.menus.has(m.id) ? ' checked' : ''}><span>📋 ${esc(m.title || '練習')}<small>${m.start_time ? esc(m.start_time) + '・' : ''}${count(m.items)}</small></span></label>`).join('');
    const rf = s.srcRefl.length ? `<label class="mv-ck"><input type="checkbox" data-mv="refl"${s.refl ? ' checked' : ''}><span>💬 練習のあと（振り返り）も一緒に<small>${s.srcRefl.map((r) => ABOUT[r.about] || '').join('・')}</small></span></label>`
      : '<div class="mv-none">💬 練習のあと（振り返り）は、この日にはまだありません</div>';
    tov.innerHTML = `<div class="rv glass mv">${head}<div class="rv-body">
      <div class="mv-from">いまの日：<b>${ylabel(s.src)}</b></div>
      <label class="tp-name">移す先の日<input type="date" data-mv="to" value="${esc(s.to)}"></label>
      <div class="mv-quick"><button class="btn sub" data-act="mv-day" data-n="-1">← 前の日 ${dlabel(addDays(s.src, -1))}</button><button class="btn sub" data-act="mv-day" data-n="1">次の日 ${dlabel(addDays(s.src, 1))} →</button></div>
      <div class="mv-h">何を移す？</div>${ms}${rf}
      <p class="sn-help">手書きのページ・文字のメモは移しません（この日のまま）</p>
      </div><div class="rv-foot"><button class="btn sub" data-act="close">やめる</button><button class="btn" data-act="mv-next"${mvOk() ? '' : ' disabled'}>次へ（確かめる）</button></div></div>`;
    return;
  }
  const d = s.dst, moving = Day.menus.filter((m) => s.menus.has(m.id));
  const what = [...moving.map((m) => `📋 ${esc(m.title || '練習')}（${count(m.items)}）`), ...(s.refl ? s.srcRefl.map((r) => `💬 練習のあと：${ABOUT[r.about] || ''}`) : [])];
  const fill = s.menus.size ? d.empty.slice(0, moving.length) : [];
  const busy = (s.menus.size ? d.full.length : 0) + (s.refl ? d.refl.length : 0);
  const there = [...(s.menus.size ? d.full.map((m) => `📋 ${esc(m.title || '練習')}（${count(m.items)}）`) : []), ...(s.refl ? d.refl.map((r) => `💬 練習のあと：${ABOUT[r.about] || ''}`) : [])];
  tov.innerHTML = `<div class="rv glass mv">${head}<div class="rv-body">
    <div class="mv-big">${dlabel(s.src)} <span>→</span> ${dlabel(s.to)}<small>に移します</small></div>
    <ul class="mv-list">${what.map((t) => `<li>${t}</li>`).join('')}</ul>
    ${fill.length ? `<div class="mv-note">📅 ${dlabel(s.to)} の予定から入った空のメニュー「${fill.map((m) => esc(m.title || '練習')).join('」「')}」に入れます</div>` : ''}
    ${busy ? `<div class="mv-warn"><b>⚠ ${dlabel(s.to)} にはもう書いてあります</b><ul class="mv-list">${there.map((t) => `<li>${t}</li>`).join('')}</ul>
      <small>どちらも消しません。どうしますか？</small></div>
      <div class="mv-opts">
        <button class="btn" data-act="mv-go" data-mode="join">つなげる<small>両方を ${dlabel(s.to)} に残す</small></button>
        <button class="btn sub" data-act="mv-go" data-mode="swap">入れかえる<small>${md(s.to)} の分は ${md(s.src)} へ</small></button>
        <button class="btn sub" data-act="close">やめる<small>何も動かさない</small></button></div>` : ''}
    </div><div class="rv-foot"><button class="btn sub" data-act="mv-back">← 戻る</button>${busy ? '' : '<button class="btn" data-act="mv-go" data-mode="join">移す</button>'}</div></div>`;
}
tov.addEventListener('change', (e) => {
  if (!TP || TP.kind !== 'move' || !MV) return;
  const el = e.target, k = el.dataset.mv;
  if (k === 'to') MV.to = el.value || '';
  else if (k === 'menu') { if (el.checked) MV.menus.add(el.value); else MV.menus.delete(el.value); }
  else if (k === 'refl') MV.refl = el.checked;
  else return;
  const nx = tov.querySelector('[data-act=mv-next]'); if (nx) nx.disabled = !mvOk();
});
let mvBusy = false;
async function mvAct(act, b) {
  if (act === 'close') { MV = null; closeOv(); return; }
  if (act === 'mv-day') { MV.to = addDays(MV.src, +b.dataset.n); mvRender(); return; }
  if (act === 'mv-back') { MV.step = 'pick'; mvRender(); return; }
  if (act === 'mv-next') {
    if (!mvOk()) return;
    b.disabled = true;
    const t = MV.to;
    const [menus, refl] = await Promise.all([
      Outbox.list('menus', 'api/menus?date=' + t, (x) => x.date === t),
      Outbox.list('reflections', 'api/reflections?date=' + t, (x) => x.date === t)]);
    if (!MV || MV.to !== t) return;
    menus.sort((a, c) => (a.start_time || '99').localeCompare(c.start_time || '99') || String(a.created_at).localeCompare(String(c.created_at)));
    MV.dst = { menus, full: menus.filter(hasItems), empty: menus.filter((m) => !hasItems(m)), refl: refl.filter(reflText), reflAll: refl };
    MV.step = 'confirm'; mvRender(); return;
  }
  if (act === 'mv-go' && !mvBusy) { mvBusy = true; try { await mvGo(b.dataset.mode); } finally { mvBusy = false; } }
}
async function mvGo(mode) {
  const s = MV, d = s.dst, src = s.src, to = s.to;
  flushAll();
  const before = [], puts = [], dels = [];               // before＝さわる行の元の形（戻すとき全部入れ直す）
  const put = (kind, orig, row) => { before.push([kind, clone(orig)]); puts.push([kind, row]); };
  const moving = Day.menus.filter((m) => s.menus.has(m.id));
  const empty = s.menus.size ? d.empty.slice() : [];
  const remap = new Map();                                 // 空のメニューへ入れた → 振り返りの menu_id を付けかえ
  for (const m of moving) {
    const e = empty.shift();
    if (e) {
      put('menus', e, { ...clone(e), items: clone(m.items), from_kind: e.from_kind || m.from_kind, from_id: e.from_id || m.from_id, class_id: e.class_id || m.class_id, updated_at: isoNow() });
      before.push(['menus', clone(m)]); dels.push(['menus', m.id]); remap.set(m.id, e.id);
    } else put('menus', m, { ...clone(m), date: to, from_kind: m.from_kind === 'calendar' ? '' : m.from_kind, updated_at: isoNow() });
  }
  if (mode === 'swap' && s.menus.size) for (const m of d.full) put('menus', m, { ...clone(m), date: src, from_kind: m.from_kind === 'calendar' ? '' : m.from_kind, updated_at: isoNow() });
  if (s.refl) {
    const there = mode === 'swap' ? [] : d.reflAll.slice();
    for (const r of s.srcRefl) {
      const mid = remap.get(r.menu_id) || r.menu_id;
      const same = there.find((x) => x.about === r.about);
      if (same) {                                          // つなげる：同じ種類の練習のあとは1つに（画面に出るのは1つだけなので）
        const j = { ...clone(same), said: [same.said, r.said].map((x) => String(x || '').trim()).filter(Boolean).join('\n'),
          points: [...(same.points || []), ...(r.points || [])], name_warn: !!(same.name_warn || r.name_warn), menu_id: same.menu_id || mid,
          status: same.status === r.status ? same.status : 'memo', updated_at: isoNow() };
        put('reflections', same, j); before.push(['reflections', clone(r)]); dels.push(['reflections', r.id]);
      } else put('reflections', r, { ...clone(r), date: to, menu_id: mid, updated_at: isoNow() });
    }
    if (mode === 'swap') for (const r of d.refl) put('reflections', r, { ...clone(r), date: src, updated_at: isoNow() });
  }
  for (const [k, row] of puts) Outbox.put(k, row);
  for (const [k, id] of dels) Outbox.del(k, id);
  MV = null; closeOv();
  const n = moving.length, nr = s.refl ? s.srcRefl.length : 0;
  await openDate(to); await Day.loading; show('menu');
  bar(`${dlabel(src)} → ${dlabel(to)} に移しました（${[n ? `メニュー${n}つ` : '', nr ? `練習のあと${nr}つ` : ''].filter(Boolean).join('・')}${mode === 'swap' ? '・入れかえ' : ''}）`, async () => {
    const seen = new Set();                                 // 同じ行が2回入っていたら、いちばん初めの形
    for (const [k, r] of before) { const key = k + '/' + r.id; if (seen.has(key)) continue; seen.add(key); Outbox.put(k, { ...clone(r), updated_at: isoNow() }); }
    await openDate(src); await Day.loading; show('menu');
  }, 20000);
}

/* =========================================================
   📦 昔の記録（Notion から。見るだけ・さがせる。メニューの部分は今日に写せる）
   ========================================================= */
let arcRows = [];
async function renderArcList() {
  const box = $('arcList'); if (!box) return;
  arcRows = await Outbox.list('archive', 'api/archive', () => false, 'notion_id');
  box.innerHTML = arcRows.length ? arcRows.map((a) => `<button class="pg" data-arc="${esc(a.notion_id)}">📦 ${a.date ? a.date.replace(/-/g, '/').replace(/\/0/g, '/') : '日付なし'} ${esc(a.title)}<small>${a.photos ? '📷' : ''}${a.hasMenu ? '📋' : ''}</small></button>`).join('')
    : '<div class="rv-empty">まだありません（引っ越しの道具はこれから）</div>';
}
async function openArchive(id) {
  const a = await Outbox.get('api/archive/' + encodeURIComponent(id));
  if (!a) return toast('読みこめませんでした');
  TP = { kind: 'arc', row: a };
  tov.hidden = false; document.body.classList.add('rv-open');
  // 上には日付と「練習メニュー」くらい（Notion の項目名は出さない）。写真の印のところに写真を出す
  const kind = a.props && typeof a.props.kind === 'string' && a.props.kind ? `<span class="chip">${esc(a.props.kind)}</span>` : '';
  const nPh = arcPhotos(a).length;
  const block = (t) => arcParts(t).map((p) => p.photo
    ? (CLOUD ? `<button class="ar-ph" data-ph="${esc(p.photo)}" title="押すと大きく見られます"><span class="ar-ph-wait">📷 写真を読みこみ中…</span></button>`
      : '<div class="ar-ph ar-ph-none">📷 写真（公開版で見られます）</div>')
    : `<p class="ar-pre">${esc(p.text)}</p>`).join('');
  tov.innerHTML = `<div class="rv glass">
    <div class="rv-head"><b>📦 昔の記録</b><span class="chip">Notion から</span><span class="rv-save">見るだけ</span><button class="ib" data-act="close" title="閉じる">✕</button></div>
    <div class="rv-body"><div class="rv-sum">
      <div class="rv-sum-top">${ylabel(a.date)} ${kind}${nPh ? ` <span class="chip">📷 ${nPh}枚</span>` : ''}</div>
      <section><p class="big">${esc(a.title || '（題なし）')}</p></section>
      ${a.menu ? `<section><h4>📋 メニュー</h4>${block(a.menu)}</section>` : ''}
      ${a.body ? `<section><h4>📝 メモ</h4>${block(a.body)}</section>` : ''}
    </div></div>
    <div class="rv-foot">${arcPlain(a.menu) ? '<button class="btn" data-act="arc-use">📋 このメニューを今日に使う</button>' : '<span></span>'}<button class="btn sub" data-act="close">閉じる</button></div></div>`;
  if (CLOUD) loadArcPhotos(tov);
}
// 写真：jr-files の鍵つきの棚から、1時間だけ見られる URL を作って出す（本人の {uid}/ の下）
async function loadArcPhotos(box) {
  let uid = '';
  try { uid = (await window.JR.ready()).uid; } catch {}
  for (const b of box.querySelectorAll('.ar-ph[data-ph]')) {
    try {
      const url = await window.JR.files.url(`${uid}/${b.dataset.ph}`, 3600);
      // loading='lazy' にしない（画面に出す前に読みこみを待つので、lazy だといつまでも読まれない）
      const img = new Image(); img.alt = '写真'; img.decoding = 'async';
      img.onload = () => { b.replaceChildren(img); b.dataset.url = url; };
      img.onerror = () => { b.innerHTML = '<span class="ar-ph-wait">📷 写真を読みこめませんでした</span>'; };
      img.src = url;
    } catch { b.innerHTML = '<span class="ar-ph-wait">📷 写真を読みこめませんでした（電波を確かめてください）</span>'; }
  }
}
// 押すと大きく見る（押すか ✕ で閉じる）
// 10/28 本人「写真は2本指で拡大できてほしい。ダブルタップのズームだけ無くして」→ 画面全体は固定のまま、写真だけを2本指で拡大・1本指で動かす
function showPhoto(url) {
  const v = document.createElement('div'); v.className = 'ph-view'; v.setAttribute('role', 'dialog');
  v.innerHTML = `<img alt="写真" src="${esc(url)}"><button class="ib" title="閉じる">✕</button>`;
  const img = v.querySelector('img');
  let sc = 1, x = 0, y = 0, start = null, moved = false;
  const put = () => { img.style.transform = `translate(${x}px,${y}px) scale(${sc})`; };
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => ({ x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 });
  v.addEventListener('touchstart', (e) => {
    const t = e.touches;
    if (t.length === 2) { moved = true; start = { d: dist(t), m: mid(t), sc, x, y }; }
    else if (t.length === 1) start = { p: { x: t[0].clientX, y: t[0].clientY }, x, y };
  }, { passive: true });
  v.addEventListener('touchmove', (e) => {
    const t = e.touches; if (!start) return;
    e.preventDefault();
    if (t.length === 2 && start.d) {
      const k = Math.min(6, Math.max(1, start.sc * dist(t) / start.d)), m = mid(t);
      x = start.x + (m.x - start.m.x); y = start.y + (m.y - start.m.y); sc = k; put();
    } else if (t.length === 1 && start.p) {
      const dx = t[0].clientX - start.p.x, dy = t[0].clientY - start.p.y;
      if (Math.abs(dx) + Math.abs(dy) > 8) moved = true;
      if (sc > 1) { x = start.x + dx; y = start.y + dy; put(); }
    }
  }, { passive: false });
  v.addEventListener('touchend', (e) => {
    if (e.touches.length === 1) start = { p: { x: e.touches[0].clientX, y: e.touches[0].clientY }, x, y };
    else if (!e.touches.length) { start = null; if (sc <= 1.02) { sc = 1; x = 0; y = 0; put(); } }
  });
  // 押しただけ（動かしていない）なら閉じる。拡大・移動のあとの指を離した時は閉じない
  v.addEventListener('click', (e) => { if (moved && !e.target.closest('.ib')) { moved = false; return; } v.remove(); });
  document.body.appendChild(v);
}
tov.addEventListener('click', (e) => { const b = e.target.closest('.ar-ph[data-url]'); if (b) { e.stopPropagation(); showPhoto(b.dataset.url); } });
// 昔のメニューの文 → 項目（1行 = 1つ。名前だけ。「15分」なども名前にそのまま残す）
function menuFromText(text) {
  return arcPlain(text).split('\n').map((l) => l.replace(/^\s*(?:[-*・●○◦]|\d{1,2}[.)．、])\s*/, '').trim()).filter(Boolean).slice(0, 60)
    .map((l) => ({ name: l.slice(0, 120), note: '' }));
}
async function arcAct(act) {
  if (act !== 'arc-use') return;
  const a = TP.row, d = today();
  closeOv();
  if (state.date !== d) await openDate(d);
  await Day.loading;
  show('menu');
  addMenu(newMenu(d, { items: menuFromText(a.menu), from_kind: 'notion', from_id: a.notion_id, title: '練習' }));
  toast('昔のメニューを今日に写しました（直せます）');
}
$('arcList').addEventListener('click', (e) => { const b = e.target.closest('[data-arc]'); if (b) { closeSide(); openArchive(b.dataset.arc); } });

/* =========================================================
   iPhone の下のタブ（📅 今日・📚 記録・🔍 さがす）
   ========================================================= */
const side = $('side'), tabs = [...document.querySelectorAll('#tabbar [data-tab]')];
function markTabs() {
  const open = side.classList.contains('open');
  if (!open && side.classList.contains('only-search')) side.classList.remove('only-search');
  const cur = !open ? 'today' : side.classList.contains('only-search') ? 'search' : 'rec';
  tabs.forEach((b) => b.classList.toggle('on', b.dataset.tab === cur));
}
new MutationObserver(markTabs).observe(side, { attributes: true, attributeFilter: ['class'] });
$('tabbar').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  const t = b.dataset.tab;
  if (t === 'today') { closeSide(); if (state.date !== today()) await openDate(today()); show('menu'); return; }
  side.classList.toggle('only-search', t === 'search');
  if (t === 'rec' && $('q').value) { $('q').value = ''; $('searchRes').hidden = true; $('searchRes').innerHTML = ''; $('sideNormal').hidden = false; }   // 11/9：さがした後に「記録」を押すと空っぽだった
  side.classList.add('open'); $('scrim').classList.add('show');
  if (t === 'search') setTimeout(() => $('q').focus(), 60);
  if (t === 'rec') { renderArcList(); window.JournalRecords?.refresh(); }   // 昔の記録・カレンダーは開くたびに読み直す（アプリを開いたあとで入った分も出す）
});

/* ---------- 起動 ---------- */
show(document.body.dataset.view || 'ink');
loadTemplates().then(() => renderMenus());
renderArcList();
reload();

window.JournalDay = Day;
window.JournalPractice = { openArchive, showPhoto, fromInk: (i = 0) => fromInk(Day.menus[i] || null, document.createElement('button')), openTemplate: (id) => { const t = Day.templates.find((x) => x.id === id); if (t) openTemplate(t); }, ready: () => Day.loading, reload, menuFromText,
  _menus: () => Day.menus, _templates: () => Day.templates };   // _ は動作確認用
