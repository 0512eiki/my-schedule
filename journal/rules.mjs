// 柔道日誌：データの形をそろえる決まり（Mac の試作サーバー server.mjs と、公開版（Supabase）の cloud.js の両方で使う）
// 形と項目名は ../supabase/journal.sql の jr_pages / jr_reviews / jr_menus / jr_templates / jr_reflections と同じ
// ブラウザでも Node でも動く（ほかのファイルを読みこまない）

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s);
export const isRid = (s) => /^\d{4}-\d{2}-\d{2}-[a-z0-9]{4,12}$/.test(s);   // 反省・メニュー・振り返りの id
export const isTid = (s) => /^[a-z0-9-]{4,40}$/.test(s);                     // 型の id（jr_templates と同じ決まり）
export const isNid = (s) => /^[A-Za-z0-9-]{8,64}$/.test(s);                  // Notion のページの番号
export const clip = (v, n) => String(v ?? '').slice(0, n);
export const isoNow = () => new Date().toISOString();
export const isoOr = (v, d) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : d);

// 手書きから読み取った文字（原本の線とは別に、となりに置く）
export function cleanRead(r) {
  if (!r || typeof r !== 'object') return null;
  const num = (v) => (Number.isFinite(+v) ? Math.round(+v * 10) / 10 : 0);
  // lines = 読み取った行と、ページの中の場所（検索で手書きの場所に飛ぶため）
  const lines = Array.isArray(r.lines) ? r.lines.slice(0, 300).map((l) => ({ t: String(l.t ?? '').slice(0, 500), x: num(l.x), y: num(l.y), w: num(l.w), h: num(l.h) })) : [];
  return { text: String(r.text ?? '').slice(0, 20000), by: String(r.by || 'mac').slice(0, 20), at: Number(r.at) || Date.now(),
    inkHash: String(r.inkHash || '').slice(0, 40), edited: !!r.edited, lines };
}
// 送られてきた反省ページを、決まった形にそろえる（変な項目は入れない）
export function cleanReview(id, b, cur) {
  const ans = {};
  for (const k of ['where', 'good', 'bad', 'feel']) {
    const a = (b.answers && b.answers[k]) || {};
    ans[k] = { text: clip(a.text, 5000), ink: Array.isArray(a.ink) ? a.ink : [], read: cleanRead(a.read) };
  }
  const fixes = (Array.isArray(b.fixes) ? b.fixes : []).slice(0, 3).map((f) => clip(f, 300));
  while (fixes.length < 3) fixes.push('');
  return {
    id, date: isDate(b.date) ? b.date : id.slice(0, 10),
    event: clip(b.event, 120), match: clip(b.match, 200), answers: ans, fixes,
    step: Math.max(0, Math.min(5, Number(b.step) || 0)), done: !!b.done,
    source: clip(b.source || (cur && cur.source) || 'app', 40), sourceHash: clip(b.sourceHash || (cur && cur.sourceHash) || '', 80),
    createdAt: (cur && cur.createdAt) || Date.now(), updatedAt: Date.now(),
  };
}
// メニューの項目 [{name, note}]（並び順のまま）。10/27 追加③：時間は書かない（本人の決まり）
// 前のデータの minutes は消さずにそのまま持つ（ある時だけ。新しく作る項目には入れない）
const mins = (v) => (v === null || v === '' ? null : Math.max(0, Math.min(600, Math.round(Number(v) || 0))));
export const cleanItems = (a) => (Array.isArray(a) ? a : []).slice(0, 60).map((it) => ({
  name: clip(it && it.name, 120), ...(it && it.minutes !== undefined ? { minutes: mins(it.minutes) } : {}), note: clip(it && it.note, 500) }));
export const FROM_KINDS = ['', 'template', 'notion', 'page', 'calendar'];
export function cleanMenu(id, b, cur) {
  const hm = (v) => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
  return { id, date: isDate(b.date) ? b.date : id.slice(0, 10), title: clip(b.title, 120),
    start_time: hm(b.start_time), end_time: hm(b.end_time), items: cleanItems(b.items),
    from_kind: FROM_KINDS.includes(b.from_kind) ? b.from_kind : '', from_id: clip(b.from_id, 80),
    class_id: isCid(b.class_id) ? b.class_id : '',   // 10/28 追加④：どのクラスのメニューか（jr_classes.id。なければ空）
    en: cleanEn(b.en),                                 // 12/19：直した英語（🇺🇸 英語で送る）。なければ null
    created_at: (cur && cur.created_at) || isoOr(b.created_at, isoNow()), updated_at: isoNow() };
}

/* ---------- 予定（Google カレンダー）から先に作るメニュー（10/27 追加②） ----------
   本部の bridge（calendarMenus → SQL）と、試作の server.mjs（honbu/data/calendar.json）の両方で使う */
// 本部の calendar.mjs の NOT_PRACTICE と routines.mjs の JUDO と同じ（本部の作業タイムなどは練習ではない）
export const NOT_PRACTICE = /^(🏯|☕|🍙|📝)|柔道ノート|柔道日誌|judo ?note/i;
export const PRACTICE_RE = /judo|柔道|練習|クラス|class|lesson|レッスン|乱取/i;
export const isPracticeTitle = (t = '') => PRACTICE_RE.test(String(t)) && !NOT_PRACTICE.test(String(t).trim());
// 短いハッシュ（英小文字と数字7文字。同じ文字なら必ず同じ）
export function hash7(s) {
  let h = 2166136261 >>> 0;
  for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36).padStart(7, '0').slice(-7);
}
export const eventKey = (e) => String((e && e.id) || `${e && e.title}|${e && e.start}`);
export const calendarMenuId = (date, e) => `${date}-c${hash7(eventKey(e))}`;
export const isCalId = (id) => /^\d{4}-\d{2}-\d{2}-c[a-z0-9]{7}$/.test(String(id || ''));
// その場所の時刻帯での「日付」と「時:分」（tz を渡さなければ、この機械の設定）
export function localParts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}
/**
 * カレンダーの予定 → 先に作っておくメニュー（items は空）
 * events: [{id, title, start, end, allDay}]（本部の calendar().events）
 * 今日（その場所の日付）から days 日後までに始まる、柔道の練習だけ。同じ予定は同じ id
 */
// cleanTitle（12/8）：予定の名前を日誌の題にする前に通す（名前を伏せる等。渡さなければそのまま＝前と同じ）
export function calendarRows(events, { days = 14, now = Date.now(), tz, isPractice = isPracticeTitle, cleanTitle = (t) => t } = {}) {
  const today = localParts(now, tz).date, until = now + days * 864e5, out = new Map();
  for (const e of events || []) {
    if (!e || e.allDay || !isPractice(e.title || '')) continue;
    const s = Date.parse(e.start), en = Date.parse(e.end);
    if (isNaN(s) || s >= until) continue;
    const a = localParts(s, tz);
    if (a.date < today) continue;
    const id = calendarMenuId(a.date, e);
    if (!out.has(id)) out.set(id, { id, date: a.date, title: clip(String(cleanTitle(String(e.title || '').trim()) || '').trim(), 120), start_time: a.hm,
      end_time: isNaN(en) || en <= s ? null : localParts(en, tz).hm, items: [], from_kind: 'calendar', from_id: clip(eventKey(e), 80) });
  }
  return [...out.values()].sort((x, y) => (x.date + x.start_time).localeCompare(y.date + y.start_time));
}

/* ---------- 手書き（読み取った文字）→ メニューの項目（10/27 追加②・③） ----------
   1行 = 1項目（名前だけ）。行の頭の・－数字などは取る。「15分」なども名前にそのまま残す（時間は取り出さない）。空の行・見出しっぽい行は飛ばす */
const HEAD_RE = /^(?:(?:今日|本日|きょう)の)?(?:練習|稽古)?(?:メニュー|menu|内容|予定|練習|稽古)(?:\s*[(（].*[)）])?$/i;
const DATE_RE = /^(?:\d{4}[\/.年-])?\d{1,2}[\/.月-]\d{1,2}日?\s*(?:[(（]?[日月火水木金土][曜]?[日]?[)）]?)?$/;
export function menuFromLines(text) {
  const out = [];
  for (const raw of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    let l = raw.trim().replace(/^[①-⑳⑴-⒇⒈-⒛❶-❿]\s*/, '');                 // 丸数字は先に（NFKC で「1」になるため）
    l = l.normalize('NFKC').replace(/\s+/g, ' ').trim();
    l = l.replace(/^\d{1,2}:\d{2}(?:\s*[~〜-]\s*\d{1,2}:\d{2})?\s*/, '');           // 行の頭の時刻（19:00 など）
    l = l.replace(/^(?:[-−–—―ー~〜*•·∙‧・●○◦◯□■☐✓✔→▶>]+|\(?\d{1,2}[.)．、:：])\s*/, '').trim();
    l = l.replace(/^(?:[-−–—―*•·∙‧・●○◦]+)\s*/, '').trim();
    if (!l || /^[\p{P}\p{S}\s]+$/u.test(l)) continue;
    const bare = l.replace(/[:：]$/, '').trim();
    if (HEAD_RE.test(bare) || DATE_RE.test(bare)) continue;
    let name = l.replace(/\s+/g, ' ').replace(/[(（]\s*[)）]/g, '').replace(/^[\s:：・\-、,]+|[\s:：・\-、,（(]+$/g, '').trim();
    if (!name) continue;
    name = name.replace(/\(/g, '（').replace(/\)/g, '）');                       // かっこは日本語の形に戻す（NFKC で半角になるため）
    out.push({ name: name.slice(0, 120), note: '' });
    if (out.length >= 60) break;
  }
  return out;
}
/* 昔の記録（Notion から）の写真の印：1行に [[写真:archive/<notion_id>/<番号>.jpg]]。写真は jr-files の {本人 uid}/ の下に置いてある */
export const ARC_PHOTO_RE = /^\s*\[\[写真:(archive\/[A-Za-z0-9-]{8,64}\/\d{1,3}\.jpg)\]\]\s*$/;
// 文 → 部品の並び（{ text } か { photo: 置き場所 }）。改行はそのまま text に残す
export function arcParts(text) {
  const out = [];
  for (const l of String(text || '').replace(/\r\n?/g, '\n').split('\n')) {
    const m = l.match(ARC_PHOTO_RE);
    if (m) { out.push({ photo: m[1] }); continue; }
    const last = out[out.length - 1];
    if (last && 'text' in last) last.text += '\n' + l; else out.push({ text: l });
  }
  return out.map((p) => ('text' in p ? { text: p.text.replace(/^\n+|\n+$/g, '') } : p)).filter((p) => !('text' in p) || p.text.trim());
}
// 写真の置き場所の並び（props.images。なければ文の中の印から）
export function arcPhotos(a) {
  const im = a && a.props && Array.isArray(a.props.images) ? a.props.images.filter((p) => /^archive\/[A-Za-z0-9-]{8,64}\/\d{1,3}\.jpg$/.test(p)) : null;
  if (im && im.length) return im;
  return [...arcParts(a && a.menu), ...arcParts(a && a.body)].filter((p) => p.photo).map((p) => p.photo);
}
// 一覧に返す形（📋 メニューあり・📷 写真の枚数）
export const arcListRow = (a) => ({ notion_id: a.notion_id, date: a.date || null, title: a.title || '', hasMenu: !!String(a.menu || '').replace(/^\s*\[\[写真:[^\]]*\]\]\s*$/gm, '').trim(), photos: arcPhotos(a).length });
// 写真の印を取った文（メニューを今日に写す・さがすとき）
export const arcPlain = (t) => String(t || '').replace(/^\s*\[\[写真:[^\]]*\]\]\s*$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

// 12/19 🇺🇸 英語で送る：直した英語をメニュー・セットに残す（次に開いたときも出す）。sig＝英語にしたときの日本語（変わったら「日本語が変わっています」）
export function cleanEn(e) {
  if (!e || typeof e !== 'object' || !Array.isArray(e.items)) return null;
  const ls = (x) => (x && typeof x === 'object' && Array.isArray(x.items) ? { title: clip(x.title, 200), items: x.items.slice(0, 60).map((it) => ({ name: clip(it && it.name, 300), note: clip(it && it.note, 800) })) } : null);
  // ai＝AI の最初の訳／back＝その日本語に戻した文／note＝意味のずれの注意／learned＝くせを覚えた時の英語（同じ文で2回覚えない）（柔道ノートと同じ形）
  return { ...ls(e), intro: clip(e.intro, 400), sig: clip(e.sig, 20000), at: isoOr(e.at, isoNow()),
    ai: ls(e.ai), back: ls(e.back), note: clip(e.note, 400), learned: clip(e.learned, 20000) };
}
export function cleanTemplate(id, b, cur) {
  return { id, name: clip(b.name, 60).trim() || '名前のない型', items: cleanItems(b.items), sort: Math.round(Number(b.sort) || 0), en: cleanEn(b.en),
    created_at: (cur && cur.created_at) || isoOr(b.created_at, isoNow()), updated_at: isoNow() };
}
// 振り返りの status：memo（打っただけ）→ heard（声・文字を文で区切った）→ summarized（本部の秘書がまとめた）→ ok（本人が「これでOK」）
export function cleanReflection(id, b, cur) {
  const points = (Array.isArray(b.points) ? b.points : []).slice(0, 200).map((p) => ({ text: clip(p && p.text, 1000), next: !!(p && p.next) }));
  return { id, date: isDate(b.date) ? b.date : id.slice(0, 10), menu_id: isRid(b.menu_id || '') ? b.menu_id : null,
    about: b.about === 'self' ? 'self' : 'class', said: clip(b.said, 40000), audio: clip(b.audio, 300), points,
    status: ['memo', 'heard', 'summarized', 'ok'].includes(b.status) ? b.status : 'memo', name_warn: !!b.name_warn,
    created_at: (cur && cur.created_at) || isoOr(b.created_at, isoNow()), updated_at: isoNow() };
}
export const byTime = (a, b) => (a.start_time || '99').localeCompare(b.start_time || '99') || String(a.created_at).localeCompare(String(b.created_at));
// 「前回の振り返りから」：その日より前で一番新しい振り返り（生徒・メニュー、まとめ済み）の「次へ」の所だけ（本番の jr_carry_over と同じ決まり）
export function carryOver(all, d) {
  const last = all.filter((r) => r.date < d && r.about === 'class' && ['summarized', 'ok'].includes(r.status))
    .sort((a, b) => b.date.localeCompare(a.date) || String(b.updated_at).localeCompare(String(a.updated_at)))[0];
  return last ? { from_date: last.date, items: last.points.filter((p) => p.next && p.text.trim()).map((p) => p.text) } : { from_date: null, items: [] };
}

/* =========================================================
   10/28 追加③：記録のカレンダー・今月の重点・クラス・今週のお便り
   見本：honbu/public/mockups/journal-records-calendar.html（本人 OK 済み）
   形と項目名は ../supabase/journal.sql の「2026-10-28 追加③」（jr_classes / jr_focus / jr_letters）と同じ
   ========================================================= */
export const isCid = (s) => /^[a-z0-9-]{4,40}$/.test(String(s || ''));          // クラスの id（型と同じ決まり。例 k-mh2x1a-ab12cd）
export const isMonth = (s) => isDate(s) && String(s).slice(8) === '01';           // その月の1日
export const monthOf = (d) => String(d).slice(0, 8) + '01';
const pd = (n) => String(n).padStart(2, '0');
const ymdOf = (dt) => `${dt.getUTCFullYear()}-${pd(dt.getUTCMonth() + 1)}-${pd(dt.getUTCDate())}`;
const utc = (d) => { const [y, m, dd] = String(d).split('-').map(Number); return new Date(Date.UTC(y, m - 1, dd)); };
export const addDaysTo = (d, n) => { const t = utc(d); t.setUTCDate(t.getUTCDate() + n); return ymdOf(t); };
export const isoDay = (d) => { const w = utc(d).getUTCDay(); return w === 0 ? 7 : w; };          // 1=月 … 7=日（jr_classes.days と同じ）
export const mondayOf = (d) => addDaysTo(d, 1 - isoDay(d));
export const isMonday = (d) => isDate(d) && isoDay(d) === 1 && ymdOf(utc(d)) === d;
export const DAY_NAMES = ['', '月', '火', '水', '木', '金', '土', '日'];
// [1,3,5] → 「月水金」（並びは月→日）
export const daysLabel = (days) => [...new Set((days || []).map(Number).filter((n) => n >= 1 && n <= 7))].sort((a, b) => a - b).map((n) => DAY_NAMES[n]).join('');
// 来週の月曜〜日曜の見出し「10/26〜11/1」
export const weekLabel = (week) => { const a = utc(week), b = utc(addDaysTo(week, 6)); return `${a.getUTCMonth() + 1}/${a.getUTCDate()}〜${b.getUTCMonth() + 1}/${b.getUTCDate()}`; };

// クラス（本人が入れる：名前・曜日・始まり・終わり）
export function cleanClass(id, b, cur) {
  const hm = (v) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(v || '') ? v : null);
  const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((x, y) => x - y);
  const name = clip(b.name, 40).trim() || [daysLabel(days), hm(b.start_time)].filter(Boolean).join(' ') || 'クラス';
  return { id, name, days, start_time: hm(b.start_time), end_time: hm(b.end_time), sort: Math.round(Number(b.sort) || 0), is_default: !!b.is_default,
    created_at: (cur && cur.created_at) || isoOr(b.created_at, isoNow()), updated_at: isoNow() };
}
// 今月の重点（1クラス × 1か月 = 1つ）。id は「月の1日-クラスの id」（例 2026-10-01-k-mh2x1a-ab12cd）
export const focusId = (month, classId) => `${month}-${classId}`;
export function parseFocusId(id) {
  const s = String(id || ''), month = s.slice(0, 10), cls = s.slice(11);
  return isMonth(month) && s[10] === '-' && isCid(cls) ? { month, class_id: cls } : null;
}
export function cleanFocus(b) {
  return { month: b.month, class_id: b.class_id, text: clip(b.text, 300), updated_at: isoNow() };
}
// 今週のお便り（本部が作る。アプリは見るだけ）。body = {counts:{practice,reflections,ink,reviews}, did:[], good:[], focus:[], next:[]}
export function cleanLetter(l) {
  const b = (l && l.body) || {}, c = b.counts || {};
  const list = (a) => (Array.isArray(a) ? a : []).map((x) => clip(typeof x === 'string' ? x : x && x.text, 300).trim()).filter(Boolean).slice(0, 12);
  const n = (v) => Math.max(0, Math.min(99, Math.round(Number(v) || 0)));
  return { week: l && l.week, title: clip(l && l.title, 80).trim() || '今週もおつかれさまでした',
    body: { counts: { practice: n(c.practice), reflections: n(c.reflections), ink: n(c.ink), reviews: n(c.reviews) }, did: list(b.did), good: list(b.good), focus: list(b.focus), next: list(b.next) },
    made_at: (l && l.made_at) || null };
}

// メニュー → どのクラスか
// ・本人が選んだクラス（class_id）があればそれ（10/28 追加④。クラスを消していたら null）
// ・選んでいない予定から入ったメニュー（from_kind='calendar'）は、曜日が合い、始まりの時刻が30分以内のクラス（時刻のないクラスは、その曜日にほかの候補がない時だけ）
export function classFor(menu, classes) {
  if (!menu || !Array.isArray(classes)) return null;
  if (menu.class_id) return classes.find((c) => c.id === menu.class_id) || null;
  if (menu.from_kind !== 'calendar' || !isDate(menu.date)) return null;
  const wd = isoDay(menu.date), min = (t) => (/^\d{2}:\d{2}/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);
  const at = min(menu.start_time);
  const cands = classes.filter((c) => (c.days || []).includes(wd));
  let best = null, bestD = Infinity;
  for (const c of cands) {
    const s = min(c.start_time);
    if (s == null || at == null) continue;
    const d = Math.abs(s - at);
    if (d <= 30 && d < bestD) { best = c; bestD = d; }
  }
  if (best) return best;
  const loose = cands.filter((c) => min(c.start_time) == null);
  return loose.length === 1 && cands.length === 1 ? loose[0] : null;
}
// その日（曜日）のクラス（並びは登録の順）
export const classesOn = (date, classes) => (isDate(date) && Array.isArray(classes) ? classes.filter((c) => (c.days || []).includes(isoDay(date))) : []);
// 始まり〜終わりの長さ（分）。どちらかがない・終わりが前なら null
export function minutesBetween(a, b) {
  const min = (t) => (/^\d{2}:\d{2}/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3, 5) : null);
  const x = min(a), y = min(b);
  return x == null || y == null || y <= x ? null : y - x;
}
// クラスを選んだ時のメニューの直し方（10/28 追加④・本人「クラスを選べたら自動的に時間とかも組み込まれる」）
// ・class_id を入れる。クラスに時刻があれば始まり・終わりもそれにする
// ・題は、まだ自分で付けていない時（空・「練習」「練習（2回目）」・予定の名前のまま・前のクラスの名前）だけクラスの名前にする
// ・予定から入ったメニュー（from_kind='calendar'）は、本人が決めたので、もう予定には合わせない（from_kind=''。from_id は残す）
export function pickClass(menu, cls, prev = null) {
  const m = { ...menu };
  const plain = !String(m.title || '').trim() || /^練習(（\d+回目）)?$/.test(m.title) || m.from_kind === 'calendar' || (prev && m.title === prev.name);
  if (!cls) { m.class_id = ''; if (prev && m.title === prev.name) m.title = '練習'; return m; }
  m.class_id = cls.id;
  if (plain) m.title = cls.name;
  if (cls.start_time) { m.start_time = cls.start_time; m.end_time = cls.end_time || null; }
  if (m.from_kind === 'calendar') m.from_kind = '';
  return m;
}

// 振り返りの1行目（まとめがあればその最初の文、なければ話した言葉の最初の行）
export const reflFirst = (r) => {
  const p = (r && Array.isArray(r.points) ? r.points : []).map((x) => String((x && x.text) || '').trim()).find(Boolean);
  return clip(p || String((r && r.said) || '').trim().split(/\n|。/)[0] || '', 80).trim();
};
/**
 * 記録のカレンダー用：その間の1日ごとのまとめ（Mac の server.mjs と公開版の cloud.js で同じ）
 * pages: [{date, ink(数か true), text}]  menus: jr_menus の形  reflections: jr_reflections の形  reviews: [{id, date, event, match}]
 * → [{date, menus:[{id,title,start_time,end_time,from_kind,n,names}], refl:[{id,about,first}], ink, text, reviews:[{id,event}]}]（何かある日だけ・日付順）
 */
export function daySummary({ pages = [], menus = [], reflections = [], reviews = [] }, from, to) {
  const out = new Map(), inR = (d) => isDate(d) && d >= from && d <= to;
  const day = (d) => { if (!out.has(d)) out.set(d, { date: d, menus: [], refl: [], ink: false, text: false, reviews: [] }); return out.get(d); };
  for (const p of pages) if (inR(p.date) && (p.ink || p.text)) { const x = day(p.date); x.ink = x.ink || !!p.ink; x.text = x.text || !!String(p.text || '').trim(); }
  for (const m of [...menus].sort(byTime)) if (inR(m.date)) {
    const items = Array.isArray(m.items) ? m.items : [];
    const names = items.map((i) => String((i && i.name) || '').trim()).filter(Boolean);
    day(m.date).menus.push({ id: m.id, title: m.title || '', start_time: m.start_time ? String(m.start_time).slice(0, 5) : null, end_time: m.end_time ? String(m.end_time).slice(0, 5) : null,
      from_kind: m.from_kind || '', class_id: m.class_id || '', n: names.length, names: names.slice(0, 6).map((s) => s.slice(0, 30)) });
  }
  for (const r of reflections) if (inR(r.date)) { const f = reflFirst(r); if (f) day(r.date).refl.push({ id: r.id, about: r.about === 'self' ? 'self' : 'class', first: f }); }
  for (const v of reviews) if (inR(v.date)) day(v.date).reviews.push({ id: v.id, event: clip(v.event, 60) });
  return [...out.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/* ---------- 2台で同じメニューを直した時に合わせる（11/9 本人「A：15秒ごとに読み直して合わせる」） ----------
   base = 前に読んだサーバーの形、mine = この端末の今の形、theirs = いまサーバーにある形（ほかの端末の直しが入っている）
   ・自分が変えていない所は、相手の直しを取る。相手が変えていない所は、自分の直しを残す
   ・項目：数が同じなら1つずつ（名前・メモごと）に同じ決まり。数がちがって両方とも直していたら、自分の項目を残す（相手の直しは次の読み直しで上書きしない）
   ・サーバーは保存のたびに自分で時刻をつけるので、時刻ではなく中身で比べる */
export const MENU_SYNC = ['title', 'start_time', 'end_time', 'items', 'class_id', 'from_kind', 'from_id', 'en'];
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const menuKey = (m) => JSON.stringify(MENU_SYNC.map((f) => (m ? m[f] ?? null : null)));
export function mergeMenu(base, mine, theirs) {
  const out = { ...mine };
  if (!base) base = theirs;
  for (const f of MENU_SYNC) {
    if (f === 'items') continue;
    if (same(mine[f], base[f])) out[f] = theirs[f];
  }
  const bi = base.items || [], mi = mine.items || [], ti = theirs.items || [];
  if (same(mi, bi)) out.items = JSON.parse(JSON.stringify(ti));
  else if (same(ti, bi)) out.items = mi;
  else if (mi.length === bi.length && ti.length === bi.length) {
    out.items = mi.map((it, i) => {
      const o = { ...it };
      for (const k of new Set([...Object.keys(it), ...Object.keys(ti[i] || {})])) if (same(it[k], bi[i]?.[k])) o[k] = ti[i]?.[k];
      return o;
    });
  } else out.items = mi;
  return out;
}

/* ---------- 項目の数（12/10 本人「200本 → 160本 のように、その場で簡単に変えたい」・見本 honbu/work/柔道日誌ピース/数の見本/A_押して板.png）----------
   数は今まで通り項目の名前の文字の中（例「打ち込み 200本」「乱取り 3分×5」）。表は変えない
   ・名前の「後ろ」にある数だけを読む（「30秒ダッシュ ×5」の 30秒、「3人打ち込み」の 3人 は名前の一部なので読まない）
   ・きざみ（本人の条件）：本・回は 10 ずつ（151 などは出ない。10 より小さい時だけ 1 ずつ）／セット・× は 1 ずつ（奇数も）／
     時間は 5〜45秒は 5・10・15・20・25・30・40・45、1分〜5分は 30秒ずつ、5分をこえたら 1分ずつ */
const AMT_UNIT = '(本|回|秒|分|セット|sets?|rounds?|ラウンド|sec|min|reps?)';
const AMT_TOK = String.raw`(?:(\d{1,4})\s*分\s*(\d{1,2})\s*秒|(\d{1,4})\s*${AMT_UNIT}|(?:×|(?<![A-Za-z])[xX])\s*(\d{1,3}))`;
const AMT_TAIL = new RegExp(String.raw`(?:[\s　・,、]*${AMT_TOK})+[\s　]*$`, 'i');
const amtTok = (t, off) => {
  const text = t[0], start = off + t.index, end = start + text.length;
  if (t[1] !== undefined) return { text, start, end, kind: 'time', val: +t[1] * 60 + +t[2], unit: '分秒' };
  if (t[5] !== undefined) return { text, start, end, kind: 'set', val: +t[5], unit: '×', x: true };
  const n = +t[3], u = t[4].toLowerCase();
  if (/^(本|回|reps?)$/.test(u)) return { text, start, end, kind: 'cnt', val: n, unit: t[4] };
  if (/^(セット|sets?|rounds?|ラウンド)$/.test(u)) return { text, start, end, kind: 'set', val: n, unit: t[4] };
  if (u === '秒' || u === 'sec') return { text, start, end, kind: 'time', val: n, unit: t[4] };
  return { text, start, end, kind: 'time', val: n * 60, unit: t[4] };   // 分・min
};
// 名前 → { base（数の前の名前）, tail（後ろの数の文字）, toks（1つずつ。start/end は名前の中の位置）}
export function splitAmt(s) {
  s = String(s || '');
  const m = s.match(AMT_TAIL);
  if (!m) return { base: s, tail: '', toks: [] };
  const toks = [], re = new RegExp(AMT_TOK, 'gi'), tailRaw = s.slice(m.index);
  let t; while ((t = re.exec(tailRaw))) toks.push(amtTok(t, m.index));
  return { base: s.slice(0, m.index).replace(/[\s　]+$/, ''), tail: tailRaw.trim(), toks };
}
const LADDER = {
  cnt: [...Array.from({ length: 10 }, (_, i) => i + 1), ...Array.from({ length: 99 }, (_, i) => 20 + i * 10)],        // 1〜10, 20, 30 … 1000
  set: Array.from({ length: 50 }, (_, i) => i + 1),
  time: [5, 10, 15, 20, 25, 30, 40, 45, ...Array.from({ length: 9 }, (_, i) => 60 + i * 30), ...Array.from({ length: 55 }, (_, i) => 360 + i * 60)], // 〜45秒, 1分〜5分は30秒, 6分〜60分
};
// − ＋ の次の数（はしごの上の、今より大きい／小さい一番近い数。端数の数からでもキリのいい数に乗る）
export function stepAmt(tok, dir) {
  const L = LADDER[tok.kind] || LADDER.set, v = tok.val;
  if (dir > 0) return L.find((x) => x > v) ?? L[L.length - 1];
  return [...L].reverse().find((x) => x < v) ?? L[0];
}
export function quickAmt(tok) {
  if (tok.kind === 'cnt') return tok.val >= 20 ? [50, 100, 150, 200, 300] : [3, 5, 8, 10];
  if (tok.kind === 'set') return [3, 4, 5, 6, 8, 10];
  return tok.val < 60 ? [20, 30, 45, 60] : [60, 120, 180, 300, 600];
}
// 数 → 文字（もとの書き方に合わせる：×6 は ×、6セット は セット、45sec は sec のまま。1分をこえた秒は「1分30秒」）
export function fmtAmt(tok, v) {
  if (tok.kind === 'cnt') return `${v}${tok.unit}`;
  if (tok.kind === 'set') return tok.x ? `×${v}` : `${v}${tok.unit}`;
  if (tok.unit === 'sec' && v < 60) return `${v}sec`;
  if (tok.unit === 'min' && v % 60 === 0) return `${v / 60}min`;
  if (v < 60) return `${v}秒`;
  return v % 60 ? `${Math.floor(v / 60)}分${v % 60}秒` : `${v / 60}分`;
}
export const amtLabel = (tok, v = tok.val) => tok.kind === 'time' ? fmtAmt({ ...tok, unit: '秒' }, v) : String(v);
// 名前の i 番目の数を新しい文字に（ほかの文字はそのまま）
export function replaceAmt(s, i, text) {
  const t = splitAmt(s).toks[i]; if (!t) return s;
  const lead = t.text.match(/^[\s　・,、]*/)[0];   // 数の前の空白・区切りはそのまま
  return s.slice(0, t.start) + lead + text + s.slice(t.end);
}
export const AMT_KINDS = [['cnt', '本数', '100本'], ['set', 'セット', '×3'], ['sec', '秒', '30秒'], ['min', '分', '3分']];
export function addAmt(s, kind) {
  s = String(s || '').replace(/[\s　]+$/, '');
  const d = (AMT_KINDS.find((k) => k[0] === kind) || AMT_KINDS[0])[2];
  return s ? `${s}${kind === 'set' && splitAmt(s).toks.length ? '' : ' '}${d}` : d;   // 「乱取り 3分」に × なら「乱取り 3分×3」
}
export function removeAmt(s, i) {
  const t = splitAmt(s).toks[i]; if (!t) return s;
  return (s.slice(0, t.start) + s.slice(t.end)).replace(/[\s　]+$/, '');
}
