/* =========================================================
   🇺🇸 メニューを英語にする（12/19 本人「日誌のメニューを英語にして誰かに送りたいときはどうしたらいい？」）
   ・この1つのファイルを、試作のサーバー（server.mjs）・画面（practice.js）・Supabase の関数（supabase/functions/jr-en）で使う
     （関数の側には build-cloud.mjs が写す。ここを直したら build し直す）
   ・訳は Supabase の関数 jr-en が Claude（Sonnet）でする（柔道ノートの訳と同じやり方・中で完結）。試作のサーバーは AI を使わない簡単な置きかえ
   ・技の名前はローマ字の柔道用語（Seoi-nage など）、ほかは短くシンプルな英語（ていねいすぎず・ラフすぎず・セミコロンなし）
   ・選手の名前らしい言葉は、AI に送る前に伏せる（tidy.mjs の maskNames）。送る前の注意は画面で（review-parse.mjs の findNameLike）
   ========================================================= */

export const EN_RULES = `You translate a Japanese judo coach's practice menu into English. He will send it to athletes, parents or other coaches (English speakers).
- Judo terms stay in romanized Japanese with the usual hyphens, first letter capitalized: Seoi-nage, Ippon-seoi-nage, Uchi-mata, O-soto-gari, O-uchi-gari, Ko-uchi-gari, Ko-soto-gari, Harai-goshi, Tai-otoshi, Sode-tsurikomi-goshi, Tomoe-nage, Sumi-gaeshi, Ura-nage, De-ashi-barai, Okuri-ashi-barai, Kesa-gatame, Yoko-shiho-gatame, Tate-shiho-gatame, Kami-shiho-gatame, Juji-gatame, Shime-waza, Kansetsu-waza, Ne-waza, Tachi-waza, Randori, Uchikomi, Nage-komi, Yakusoku-geiko, Kumikata, Ukemi, Kuzushi, Tsurite, Hikite, Kenka-yotsu, Ai-yotsu.
- Everything else: short, simple English. Not too formal, not too casual. Like a coach's whiteboard. No semicolons.
- Counts and time: 10本×3 → 10 reps x 3, 5本×6 → 5 reps x 6, 3分×5 → 3 min x 5, 30秒×4 → 30 sec x 4, 45秒 → 45 sec, ×2 → x 2.
- Translate each line on its own. Same number of items, same order. Do not add, drop, merge or explain anything.
- An empty note stays "". A title that is just 練習 becomes "Practice".
- Names are hidden as 〇〇 (〇〇くん, 〇〇さん). Write them as [name]. Never guess a name.`;

export const EN_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['title', 'items'],
  properties: {
    title: { type: 'string' },
    items: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['name', 'note'], properties: { name: { type: 'string' }, note: { type: 'string' } } } },
  },
};

// 送る中身を整える（長すぎる分は切る・空の行は送らない）
export function cleanMenuIn(b) {
  const items = (Array.isArray(b && b.items) ? b.items : []).slice(0, 60)
    .map((it) => ({ name: String((it && it.name) || '').slice(0, 200), note: String((it && it.note) || '').slice(0, 600) }))
    .filter((it) => it.name.trim() || it.note.trim());
  return { title: String((b && b.title) || '').slice(0, 120), items };
}
export function enMessage({ title, items }, habits = []) {
  const hs = (habits || []).filter((h) => h && String(h.rule || '').trim()).slice(0, 40);
  return (hs.length ? `This coach's translation preferences (from his edits in Judo Note). Follow them when they fit a menu:\n${hs.map((h) => `- ${h.rule}${h.example ? ` (e.g. ${h.example})` : ''}`).join('\n')}\n\n` : '')
    + `Translate this practice menu. Reply in the JSON format.\n${JSON.stringify({ title, items })}`;
}
// AI の返事を確かめる（数が合わなければ使わない）
export function parseEn(text, n) {
  let j; try { j = typeof text === 'string' ? JSON.parse(text) : text; } catch { return null; }
  if (!j || !Array.isArray(j.items) || j.items.length !== n) return null;
  const s = (v) => String(v || '').replace(/;/g, ',').trim();
  return { title: s(j.title) || 'Practice', items: j.items.map((it) => ({ name: s(it && it.name), note: s(it && it.note) })) };
}

// 試作（AI なし）：よく出る言葉だけ置きかえる。公開版は jr-en が Claude で訳す
const SIMPLE = [['一本背負い投げ', 'Ippon-seoi-nage'], ['背負い投げ', 'Seoi-nage'], ['内股', 'Uchi-mata'], ['大外刈り', 'O-soto-gari'], ['大内刈り', 'O-uchi-gari'], ['小内刈り', 'Ko-uchi-gari'],
  ['払い腰', 'Harai-goshi'], ['体落とし', 'Tai-otoshi'], ['準備運動', 'Warm-up'], ['受け身', 'Ukemi'], ['移動打ち込み', 'Moving uchikomi'], ['打ち込み', 'Uchikomi'], ['投げ込み', 'Nage-komi'],
  ['寝技乱取り', 'Ne-waza randori'], ['立ち技乱取り', 'Tachi-waza randori'], ['寝技打ち込み', 'Ne-waza uchikomi'], ['寝技', 'Ne-waza'], ['立ち技', 'Tachi-waza'], ['乱取り', 'Randori'],
  ['組み手', 'Kumikata'], ['補強', 'Conditioning'], ['練習', 'Practice'], ['人', ' people'], ['本', ' reps'], ['分', ' min'], ['秒', ' sec'], ['×', ' x ']];
export function simpleEn(s) {
  let t = String(s || '');
  for (const [a, b] of SIMPLE) t = t.split(a).join(b);
  return t.replace(/\s+/g, ' ').replace(/(\d) (reps|min|sec)/g, '$1 $2').trim();
}

// 送る文（コピー・共有）。date = 'YYYY-MM-DD'（なければ日付の行なし）
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function enDate(d) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || '')); if (!m) return '';
  const x = new Date(+m[1], +m[2] - 1, +m[3]);
  return `${DOW[x.getDay()]}, ${MON[x.getMonth()]} ${x.getDate()}`;
}
export function composeEn({ title, items, date, intro }) {
  const head = [String(intro || '').trim(), [String(title || '').trim() || 'Practice', enDate(date)].filter(Boolean).join(' - ')].filter(Boolean);
  const lines = (items || []).filter((it) => String(it.name || '').trim() || String(it.note || '').trim())
    .map((it, i) => `${i + 1}. ${String(it.name || '').trim()}${String(it.note || '').trim() ? ` (${String(it.note).trim()})` : ''}`);
  return [...head, '', ...lines].join('\n').trim();
}
