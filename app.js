/* =====================================================================
   لمّة — غرف مراجعة بأسئلة من بنك أسئلة.
   موقع واحد بدخولين:
     • دخول الطالب: يعمل غرفة (أو يدخل بكود)، يختار مادة ورقم درس ووقت مراجعة،
       وفي الميعاد كل أعضاء الغرفة بياخدوا نفس الأسئلة من البنك.
     • دخول صاحب البنك (#/bank): هو اللي بيدخّل الأسئلة بنفسه، يدوي أو استيراد ملف.

   الملف مقسّم لأجزاء. ٣ حاجات اتفصلت عن بعض علشان تتبدل بعدين من غير ما نعيد الكتابة:
     (أ) Store          = حالة الغرف (قراءة/كتابة). النسخة دي localStorage، والسيرفر يحل محلها هنا بس.
     (ب) BankStore      = بنك الأسئلة (قراءة/كتابة). نفس الفكرة.
     (ج) QuestionSource = مصدر أسئلة المراجعة. دلوقتي من البنك، ومصدر ذكاء اصطناعي يتضاف جنبه.
   ===================================================================== */
'use strict';

/* ---------- ١) الثوابت (أي رقم في الموقع هنا) ---------- */
const RULES = {
  MAX_MEMBERS: 10,          // أقصى عدد أعضاء في الغرفة
  MAX_Q_PER_REVIEW: 10,     // أقصى عدد أسئلة في مراجعة واحدة
  SECONDS_PER_Q: 30,        // وقت السؤال
  POINTS_CORRECT: 100,      // نقط الإجابة الصح
  POINTS_SPEED_MAX: 50,     // أقصى نقط سرعة (بتقل لحد صفر عند آخر ثانية)
  STARTER_SUBJECTS: ['اللغة العربية', 'اللغة الإنجليزية', 'التاريخ'] // مواد البداية (من غير أي أسئلة)
};
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // من غير O/0 وI/1 علشان متتلخبطش

/* ---------- ٢) دوال مساعدة ---------- */
const $ = id => document.getElementById(id);
const n = x => Number(x).toLocaleString('ar-EG');                 // أرقام عربية
/* الجمع الصح بالعربي: ١ سؤال، ٢ سؤالان، من ٣ لـ ١٠ أسئلة، ومن ١١ سؤالًا.
   pl بترجّع الرقم مع الكلمة، وnoun بترجّع الكلمة لوحدها (لما الرقم معروض لوحده جنبها). */
const pl = (x, one, two, few, many) => { x = Math.abs(Number(x) || 0); return `${n(x)} ${noun(x, one, two, few, many)}`; };
const noun = (x, one, two, few, many) => { x = Math.abs(Number(x) || 0); return x === 1 ? one : x === 2 ? two : x <= 10 ? few : many; };
const qCount = x => pl(x, 'سؤال', 'سؤالان', 'أسئلة', 'سؤالًا');   // عدّاد الأسئلة
const lCount = x => pl(x, 'درس', 'درسان', 'دروس', 'درسًا');       // عدّاد الدروس
const rCount = x => pl(x, 'مراجعة', 'مراجتان', 'مراجعات', 'مراجعة'); // عدّاد المراجعات
const aCount = x => pl(x, 'إجابة صح', 'إجابتان صح', 'إجابات صح', 'إجابة صح'); // عدّاد الإجابات الصح
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const genCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
const colorOf = id => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]; // لون ثابت لكل عضو
// سطر معلومات: كل جزء في span لوحده علشان الأرقام العربي ميتلخبطش مع الاتجاه
const meta = (...p) => `<span class="meta">${p.filter(Boolean).map(x => `<span>${x}</span>`).join('')}</span>`;
// تاريخ ووقت بالعربي المصري
const fmtTime = ts => new Date(ts).toLocaleString('ar-EG', { weekday: 'long', hour: 'numeric', minute: '2-digit' });
// قيمة input من نوع datetime-local بتوقيت الجهاز
const localInput = ts => new Date(ts - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);
// عدّاد تنازلي مقروء: "٢ دقيقة و٥ ثانية"
function countdown(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return (h ? n(h) + ' ساعة و' : '') + (h || m ? n(m) + ' دقيقة و' : '') + n(sec) + ' ثانية';
}

/* ---------- (أ) Store: حالة كل الغرف ----------
   الشكل: { rooms: { CODE: room } }. عشان نركّب سيرفر بعدين: اعمل كائن بنفس الدوال
   (read, write, mutate, createRoom, onChange) وبدّل Store بيه. باقي الموقع مبيعرفش localStorage. */
const Store = {
  KEY: 'lamma-v2',
  read() { try { return JSON.parse(localStorage.getItem(this.KEY)) || { rooms: {} }; } catch (e) { return { rooms: {} }; } },
  write(db) { localStorage.setItem(this.KEY, JSON.stringify(db)); },
  // بنقرا أحدث نسخة، نعدّل، نكتب. كده لو تبويبين كتبوا في نفس اللحظة محدش بيمسح شغل التاني.
  mutate(code, fn) {
    const db = this.read(), room = db.rooms[code];
    if (!room) return { ok: false, error: 'الغرفة دي مش موجودة' };
    const res = fn(room) || { ok: true };
    this.write(db); return res;
  },
  createRoom(room) { const db = this.read(); db.rooms[room.code] = room; this.write(db); },
  // حدث storage بيتبعت للتبويبات التانية لما تبويب يكتب. ده اللي بيخلّي التبويبات تتكلم مع بعض.
  onChange(cb) { window.addEventListener('storage', e => { if (e.key === this.KEY) cb(); }); }
};

/* ---------- (ب) BankStore: بنك الأسئلة ----------
   الشكل: { subjects: [ { id, name, lessons: [ { n, questions: [ { id, q, opts[4], ans(0-3) } ] } ] } ] }
   الدرس بيتعرّف برقمه n. ممكن يبقى درس موجود من غير أسئلة (ده بالظبط "ناقص"). */
const BankStore = {
  KEY: 'lamma-bank-v1',
  read() {
    try { const b = JSON.parse(localStorage.getItem(this.KEY)); if (b && b.subjects) return b; } catch (e) { /* هنبدأ من جديد */ }
    const b = { subjects: RULES.STARTER_SUBJECTS.map(name => ({ id: uid(), name, lessons: [] })) };
    this.write(b); return b;
  },
  write(b) { localStorage.setItem(this.KEY, JSON.stringify(b)); },
  mutate(fn) { const b = this.read(); const r = fn(b) || { ok: true }; this.write(b); return r; },
  onChange(cb) { window.addEventListener('storage', e => { if (e.key === this.KEY) cb(); }); }
};
const subjectOf = (bank, id) => bank.subjects.find(s => s.id === id);
const lessonOf = (subj, num) => subj && subj.lessons.find(l => l.n === num);
function ensureLesson(subj, num) {
  let l = lessonOf(subj, num);
  if (!l) { subj.lessons.push(l = { n: num, questions: [] }); subj.lessons.sort((a, b) => a.n - b.n); }
  return l;
}
// تغطية البنك: كام مادة وكام درس وكام درس فيه أسئلة، وقايمة الدروس اللي من غير أسئلة
function bankCoverage(bank) {
  let lessons = 0, withQ = 0, questions = 0; const gaps = [];
  bank.subjects.forEach(s => s.lessons.forEach(l => {
    lessons++; questions += l.questions.length;
    if (l.questions.length) withQ++; else gaps.push({ subject: s, n: l.n });
  }));
  return { subjects: bank.subjects.length, lessons, withQ, questions, gaps };
}

/* ---------- (ج) QuestionSource: مصدر أسئلة المراجعة ----------
   كل مصدر عنده forLesson(subjectId, lessonNumber) ويرجّع أسئلة الدرس.
   المراجعة بتاخد "نسخة" من الأسئلة وقت ما تتعمل، فكل الأعضاء بيحلوا نفس الحاجة حتى لو
   صاحب البنك عدّل بعد كده. مصدر ذكاء اصطناعي بعدين بيتحط هنا من غير ما نغيّر المراجعة. */
const QuestionSource = {
  bank: {
    label: 'بنك الأسئلة',
    forLesson(subjectId, num) {
      const l = lessonOf(subjectOf(BankStore.read(), subjectId), num);
      return l ? l.questions.slice(0, RULES.MAX_Q_PER_REVIEW).map(q => ({ id: q.id, q: q.q, opts: q.opts.slice(), ans: q.ans })) : [];
    }
  },
  active: 'bank'
};

/* ---------- ٣) منطق الغرفة (دوال صافية) ---------- */
const memberOf = (room, id) => room.members.find(m => m.id === id);
const isOpen = r => Date.now() >= r.at;                                    // ميعاد المراجعة جه؟
const attemptOf = (room, rid, mid) => (room.attempts[rid] || {})[mid];
function pointsFor(correct, ms) {                                           // صح = ١٠٠ + سرعة (٥٠ لو فورًا → ٠ عند آخر ثانية)
  if (!correct) return 0;
  return RULES.POINTS_CORRECT + Math.round(RULES.POINTS_SPEED_MAX * Math.max(0, 1 - ms / (RULES.SECONDS_PER_Q * 1000)));
}
function scoreIn(room, rid, mid) {                                          // نتيجة عضو في مراجعة واحدة
  const a = attemptOf(room, rid, mid), r = room.reviews.find(x => x.id === rid);
  const ans = a ? Object.values(a.answers) : [];
  return { pts: ans.reduce((s, x) => s + x.pts, 0), correct: ans.filter(x => x.correct).length, total: r ? r.questions.length : 0, done: !!(a && a.done), started: !!a };
}
function scoreOf(room, mid) {                                               // مجموع نقط عضو في الغرفة كلها
  let pts = 0, correct = 0, answered = 0, done = 0;
  room.reviews.forEach(r => { const s = scoreIn(room, r.id, mid); pts += s.pts; correct += s.correct; if (s.started) answered += Object.keys(attemptOf(room, r.id, mid).answers).length; if (s.done) done++; });
  return { pts, correct, answered, done };
}

/* النواقص (بالتعريف الجديد، وبنفس الأسلوب غير اللايم):
   ١) نواقص البنك: دروس موجودة في البنك ومفيهاش أسئلة لسه.
   ٢) نواقص الغرفة: دروس فيها أسئلة والغرفة لسه ما راجعتهاش (مفيش مراجعة ميعادها جه ليها). */
function roomGaps(bank, room) {
  const reviewed = new Set(room.reviews.filter(isOpen).map(r => r.subjectId + ':' + r.n));
  const out = [];
  bank.subjects.forEach(s => {
    const withQ = s.lessons.filter(l => l.questions.length);
    if (!withQ.length) return;
    out.push({ subject: s, total: withQ.length, missing: withQ.filter(l => !reviewed.has(s.id + ':' + l.n)).map(l => l.n) });
  });
  return out;
}

/* ---------- ٤) استيراد وتصدير البنك ----------
   صيغة CSV (سطر لكل سؤال):  الدرس, السؤال, اختيار١, اختيار٢, اختيار٣, اختيار٤, الإجابة الصح (١ إلى ٤)
   صيغة JSON: { "subjects":[ { "name":"..", "lessons":[ { "n":1, "questions":[ { "q":"..", "options":[".",".",".","."], "answer":1 } ] } ] } ] }
   (ممكن كمان { "lessons":[...] } أو مصفوفة دروس مباشرة، وتتضاف للمادة المختارة.) */
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], f = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else inQ = false; } else f += c; }
    else if (c === '"') inQ = true;
    else if (c === delim) { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim()));
}
const toInt = v => { const s = String(v).trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)); return /^\d+$/.test(s) ? parseInt(s, 10) : NaN; };

// بيحوّل أي ملف (CSV/JSON) لقايمة موحّدة { subjectName|null, n, q, opts, ans } + أخطاء بأرقام السطور
function parseImport(text, fileName) {
  const items = [], errors = [];
  const add = (subjectName, lesson, q, opts, answer, where) => {
    const num = toInt(lesson), a = toInt(answer);
    q = String(q || '').trim(); opts = (opts || []).map(o => String(o == null ? '' : o).trim());
    if (!(num >= 1)) return errors.push(`${where}: رقم الدرس مش صح`);
    if (!q) return errors.push(`${where}: السؤال فاضي`);
    if (opts.length !== 4 || opts.some(o => !o)) return errors.push(`${where}: لازم ٤ اختيارات مش فاضيين`);
    if (!(a >= 1 && a <= 4)) return errors.push(`${where}: الإجابة الصح لازم تبقى من ١ إلى ٤`);
    items.push({ subjectName, n: num, q, opts, ans: a - 1 });
  };
  const looksJSON = /\.json$/i.test(fileName || '') || /^\s*[\[{]/.test(text);
  if (looksJSON) {
    let data; try { data = JSON.parse(text); } catch (e) { return { items, errors: ['الملف مش JSON سليم'] }; }
    const lessonsOf = (name, lessons) => (lessons || []).forEach((l, li) => (l.questions || []).forEach((q, qi) =>
      add(name, l.n != null ? l.n : l.lesson, q.q != null ? q.q : q.question, q.options || q.opts, q.answer, `درس ${l.n != null ? l.n : l.lesson} سؤال ${qi + 1}`)));
    if (Array.isArray(data)) lessonsOf(null, data);
    else if (data.subjects) data.subjects.forEach(s => lessonsOf(s.name, s.lessons));
    else if (data.lessons) lessonsOf(null, data.lessons);
    else errors.push('مش لاقي subjects ولا lessons في الملف');
  } else {
    let rows = parseCSV(text);
    if (rows.length && isNaN(toInt(rows[0][0]))) rows = rows.slice(1); // أول سطر عناوين
    rows.forEach((r, i) => add(null, r[0], r[1], r.slice(2, 6), r[6], `سطر ${n(i + 1)}`));
  }
  return { items, errors };
}
// بيطبّق القايمة على البنك. السؤال المتكرر في نفس الدرس بيتخطّى.
function applyImport(bank, items, currentSubjectId) {
  let added = 0, dup = 0; const touched = new Set();
  items.forEach(it => {
    let subj = it.subjectName ? bank.subjects.find(s => s.name === it.subjectName) : subjectOf(bank, currentSubjectId);
    if (!subj && it.subjectName) bank.subjects.push(subj = { id: uid(), name: it.subjectName, lessons: [] });
    if (!subj) return;
    const l = ensureLesson(subj, it.n);
    if (l.questions.some(q => q.q === it.q)) return dup++;
    l.questions.push({ id: uid(), q: it.q, opts: it.opts, ans: it.ans }); added++; touched.add(subj.id + ':' + it.n);
  });
  return { added, dup, lessons: touched.size };
}
function exportJSON(bank) {
  return JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), subjects: bank.subjects.map(s => ({
    name: s.name, lessons: s.lessons.map(l => ({ n: l.n, questions: l.questions.map(q => ({ q: q.q, options: q.opts, answer: q.ans + 1 })) })) })) }, null, 2);
}
function exportCSV(subj) {
  const cell = v => /[",;\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const rows = [['lesson', 'question', 'option1', 'option2', 'option3', 'option4', 'answer']];
  subj.lessons.forEach(l => l.questions.forEach(q => rows.push([l.n, q.q, ...q.opts, q.ans + 1])));
  return '\uFEFF' + rows.map(r => r.map(x => cell(String(x))).join(',')).join('\n');
}
function download(name, text, type) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

/* ---------- ٥) هويّتي في التبويب ده ----------
   sessionStorage خاص بكل تبويب: فكل تبويب = طالب مختلف. ده اللي بيخلّي ٣ تبويبات = ٣ طلبة. */
const Me = {
  get() { try { return JSON.parse(sessionStorage.getItem('lamma-me')); } catch (e) { return null; } },
  set(code, id) { sessionStorage.setItem('lamma-me', JSON.stringify({ code, id })); },
  clear() { sessionStorage.removeItem('lamma-me'); }
};
function ctx() {
  const me = Me.get(); if (!me) return null;
  const room = Store.read().rooms[me.code], member = room && memberOf(room, me.id);
  if (!member) { Me.clear(); return null; }
  return { room, member, code: me.code, id: me.id };
}

/* ---------- ٦) حالة العرض (مش بتتحفظ) ---------- */
let ui = { tab: 'room', home: 'create', run: null, view: null, pending: false, bank: { sid: null, n: null, edit: null }, imp: null };
let tick = null, clock = null;

/* ---------- ٧) الرسم ---------- */
const ic = {
  room: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
  board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>',
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M3 20c0-3 2.2-5 5-5s5 2 5 5M11 20c0-3 2.2-5 5-5s5 2 5 5"/></svg>'
};
const brand = (t = 'لمّة') => `<div class="brand"><span class="logo">${ic.logo}</span>${t}</div>`;
const avatar = (m, s = 36) => `<span class="av" style="width:${s}px;height:${s}px;background:${colorOf(m.id)};font-size:${s * 0.45}px">${esc([...m.name][0] || '؟')}</span>`;
function bind(root) { root.querySelectorAll('[data-act]').forEach(el => { el.onclick = () => ACTIONS[el.dataset.act](el.dataset.arg, el); }); }

function render() {
  clearInterval(tick); clearInterval(clock);
  const app = $('app');
  if (location.hash.startsWith('#/bank')) return renderBank(app);
  const c = ctx();
  if (!c) return renderHome(app);
  // لو في كويز شغال في التبويب ده: شاشة كاملة
  if (ui.run) {
    const a = attemptOf(c.room, ui.run, c.id);
    if (a && !a.done) return renderRun(app, c);
    ui.run = null;
  }
  const { room, member } = c;
  const body = ui.view ? viewResult(c) : { room: viewRoom, reviews: viewReviews, board: viewBoard }[ui.tab](c);
  const tabs = [['room', 'الغرفة', ic.room], ['reviews', 'المراجعات', ic.quiz], ['board', 'الترتيب', ic.board]];
  app.innerHTML = `<div class="screen">
      <div class="hero">${brand()}
        <div class="row between"><div><small>غرفة</small><h1>${esc(room.name)}</h1></div>
          <div class="who">${avatar(member, 40)}<span>${esc(member.name)}</span></div></div></div>
      <div class="pull">${body}</div></div>
    <nav class="nav">${tabs.map(([k, l, i]) => `<button class="${ui.tab === k && !ui.view ? 'on' : ''}" data-tab="${k}">${i}${l}</button>`).join('')}</nav>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; ui.view = null; render(); window.scrollTo(0, 0); });
  bind(app); startClock(room);
}
// عدّادات الميعاد: بنحدّثها كل ثانية من غير ما نعيد رسم الصفحة، ولما ميعاد يجي بنعيد الرسم
function startClock() {
  const els = () => [...document.querySelectorAll('.cd[data-at]')];
  if (!els().length) return;
  clock = setInterval(() => {
    let fire = false;
    els().forEach(e => { const left = +e.dataset.at - Date.now(); if (left <= 0) fire = true; else e.textContent = countdown(left); });
    if (fire && !($('ov')) && !isTyping()) render();
  }, 1000);
}
const isTyping = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT') && a.type !== 'file'; };

/* --- الصفحة الأولى --- */
function renderHome(app) {
  const create = ui.home === 'create';
  app.innerHTML = `<div class="welcome">
    <div style="padding-top:26px">${brand()}</div>
    <div class="big">راجعوا مع بعض.<br>اتحدّوا في نفس الأسئلة.</div>
    <p>اعملوا غرفة، اختاروا درس وميعاد، وفي الميعاد كل واحد بياخد نفس الأسئلة. والموقع يوريكم الدروس اللي لسه ما اتراجعتش.</p>
    <div class="tog"><button class="${create ? 'on' : ''}" data-act="homeTab" data-arg="create">اعمل غرفة</button><button class="${create ? '' : 'on'}" data-act="homeTab" data-arg="join">ادخل بكود</button></div>
    ${create ? `<label class="field"><span class="wl">اسم الغرفة</span><input id="rn" type="text" maxlength="30" placeholder="مثلاً: شلة التاريخ"></label>`
             : `<label class="field"><span class="wl">كود الغرفة</span><input id="rc" type="text" maxlength="5" placeholder="٥ حروف" style="letter-spacing:6px;text-align:center;direction:ltr;text-transform:uppercase"></label>`}
    <label class="field"><span class="wl">اسمك</span><input id="mn" type="text" maxlength="20" placeholder="مثلاً: فارس"></label>
    <div id="herr" class="err" style="color:#ffb4a8"></div>
    <button class="btn primary" data-act="${create ? 'createRoom' : 'joinRoom'}" style="margin-top:10px">${create ? 'اعمل الغرفة' : 'ادخل'}</button>
    <button class="btn" style="margin-top:8px;color:rgba(255,255,255,.8);background:rgba(255,255,255,.1)" data-act="gotoBank">دخول صاحب البنك</button>
    <div class="demo"><b>تجربة على جهاز واحد</b>
      افتح الموقع في ٣ تبويبات: كل تبويب طالب مختلف وبيشوفوا بعض فعلاً. دخول صاحب البنك من غير تسجيل في النسخة دي. الغرف بين أجهزة مختلفة محتاجة سيرفر، وده الخطوة الجاية.</div></div>`;
  bind(app);
}

/* --- تبويب الغرفة --- */
function viewRoom({ room, member }) {
  const bank = BankStore.read(), cov = bankCoverage(bank), gaps = roomGaps(bank, room);
  const bankGap = cov.gaps.length
    ? `<div class="card gapcard"><div class="row between"><h3>لسه مفيش أسئلة ليها</h3><span class="chip stale">${lCount(cov.gaps.length)}</span></div>
        <p class="muted">دروس موجودة في البنك وصاحب البنك لسه ما دخّلش أسئلتها.</p>
        <div class="gaplist">${cov.gaps.map(g => `<span class="gp">${esc(g.subject.name)} · درس ${n(g.n)}</span>`).join('')}</div></div>` : '';
  const roomGap = `<div class="card gapcard"><div class="row between"><h3>لسه ما اتراجعش</h3>
      <span class="chip ${gaps.some(g => g.missing.length) ? 'stale' : 'ok'}">${gaps.some(g => g.missing.length) ? 'فيه دروس' : 'راجعتوا كله'}</span></div>
      ${gaps.length ? gaps.map(g => `<div class="gsub"><div class="row between"><b>${esc(g.subject.name)}</b><span class="muted">${n(g.total - g.missing.length)} من ${n(g.total)} اتراجعوا</span></div>
        <div class="bar"><i style="width:${Math.round((g.total - g.missing.length) / g.total * 100)}%"></i></div>
        ${g.missing.length ? `<div class="gaplist">${g.missing.map(x => `<span class="gp">درس ${n(x)}</span>`).join('')}</div>` : '<p class="muted">كل الدروس اتراجعت.</p>'}</div>`).join('')
        : '<p class="muted">لسه مفيش أسئلة في البنك علشان تتراجع.</p>'}
      ${gaps.some(g => g.missing.length) ? '<p class="muted" style="margin-top:8px">ده مش تقصير من حد. دي دروس الغرفة لسه ما وصلتلهاش.</p>' : ''}</div>`;
  return `<div class="card"><div class="row between"><div><small class="muted">كود الغرفة</small><div class="code">${room.code}</div></div>
      <button class="btn ghost sm" data-act="copy">انسخ</button></div>
      <p class="muted">ابعته لصحابك. الغرفة بتسع ${n(RULES.MAX_MEMBERS)} أعضاء.</p></div>
    <div class="card"><div class="row between"><h3>الأعضاء</h3><span class="chip new">${n(room.members.length)} من ${n(RULES.MAX_MEMBERS)}</span></div>
      <div class="members">${room.members.map(m => { const s = scoreOf(room, m.id);
        return `<div class="mrow">${avatar(m)}<span class="grow"><b>${esc(m.name)}</b>${m.id === room.hostId ? ' <small class="muted">· صاحب الغرفة</small>' : ''}</span><span class="muted">${s.done ? rCount(s.done) : 'لسه'}</span></div>`; }).join('')}</div></div>
    ${roomGap}${bankGap}
    <div class="note">النسخة دي بتجمع التبويبات على جهاز واحد (localStorage). الغرف الحقيقية بين أجهزة مختلفة محتاجة سيرفر، وده الخطوة الجاية.</div>`;
}

/* --- تبويب المراجعات --- */
function viewReviews({ room, member }) {
  const list = room.reviews.slice().sort((a, b) => b.at - a.at);
  return `<button class="btn primary" data-act="newReview" style="margin-bottom:14px">+ مراجعة جديدة</button>
    ${list.length ? list.map(r => {
      const open = isOpen(r), a = attemptOf(room, r.id, member.id);
      const done = room.members.filter(m => { const x = attemptOf(room, r.id, m.id); return x && x.done; }).length;
      const state = !open ? `<span class="chip new">هتبدأ بعد <span class="cd" data-at="${r.at}">${countdown(r.at - Date.now())}</span></span>`
        : a && a.done ? '<span class="chip ok">خلصت</span>' : a ? '<span class="chip stale">لسه بتحل</span>' : '<span class="chip ok">مفتوحة</span>';
      const btn = !open ? '' : a && a.done ? `<button class="btn ghost sm" data-act="result" data-arg="${r.id}">شوف إجاباتك</button>`
        : `<button class="btn primary sm" data-act="startReview" data-arg="${r.id}">${a ? 'كمّل' : 'ابدأ'}</button>`;
      return `<div class="card"><div class="row between"><div class="grow"><b style="font-size:18px">${esc(r.subjectName)} · درس ${n(r.n)}</b>
          <div class="muted">${meta(n(r.questions.length) + ' أسئلة', fmtTime(r.at), 'بواسطة ' + esc((memberOf(room, r.by) || { name: '؟' }).name))}</div></div>${state}</div>
        <div class="row between" style="margin-top:10px"><span class="muted">خلّص ${n(done)} من ${n(room.members.length)} أعضاء</span>${btn}</div></div>`;
    }).join('') : '<div class="card empty">لسه مفيش مراجعات. اعمل واحدة واختار المادة والدرس والميعاد.</div>'}`;
}

/* --- نتيجة مراجعة (بتظهر بعد ما العضو يخلص بس) --- */
function viewResult({ room, member }) {
  const r = room.reviews.find(x => x.id === ui.view), a = r && attemptOf(room, r.id, member.id);
  if (!r || !a || !a.done) { ui.view = null; return viewReviews({ room, member }); }
  const s = scoreIn(room, r.id, member.id), letters = ['أ', 'ب', 'ج', 'د'];
  const ranks = room.members.map(m => ({ m, s: scoreIn(room, r.id, m.id) })).filter(x => x.s.done).sort((x, y) => y.s.pts - x.s.pts);
  return `<button class="link" data-act="backReviews" style="margin-bottom:10px">رجوع للمراجعات</button>
    <div class="card rec"><span class="tag">${esc(r.subjectName)} · درس ${n(r.n)}</span><div class="name" style="font-size:36px">${n(s.pts)} نقطة</div>
      <p class="muted">${aCount(s.correct)} من أصل ${qCount(s.total)}</p></div>
    <div class="card"><h3>إجاباتك</h3>${r.questions.map((q, i) => { const x = a.answers[q.id] || { choice: -1, correct: false, pts: 0 };
      return `<div class="rq ${x.correct ? 'ok' : 'bad'}"><div class="row between"><b>${n(i + 1)}. ${esc(q.q)}</b><span class="chip ${x.correct ? 'ok' : 'stale'}">${x.correct ? '+' + n(x.pts) : 'غلط'}</span></div>
        ${q.opts.map((o, k) => `<div class="ra ${k === q.ans ? 'right' : x.choice === k ? 'wrong' : ''}"><span class="lt2">${letters[k]}</span>${esc(o)}${k === q.ans ? ' <em>الصح</em>' : x.choice === k ? ' <em>إجابتك</em>' : ''}</div>`).join('')}
        ${x.choice === -1 ? '<p class="muted">الوقت خلص من غير إجابة.</p>' : ''}</div>`; }).join('')}</div>
    <div class="card"><h3>نتيجة الغرفة في المراجعة دي</h3>${ranks.map((x, i) => `<div class="see">${avatar(x.m, 30)}<span class="grow"><b>${n(i + 1)}. ${esc(x.m.name)}</b></span><span class="pts">${n(x.s.pts)}</span></div>`).join('')}</div>`;
}

/* --- تبويب الترتيب --- */
function viewBoard({ room, member }) {
  const rows = room.members.map(m => ({ m, s: scoreOf(room, m.id) })).sort((a, b) => b.s.pts - a.s.pts || a.m.name.localeCompare(b.m.name, 'ar'));
  const max = Math.max(1, ...rows.map(r => r.s.pts));
  const finished = room.reviews.filter(r => room.members.some(m => scoreIn(room, r.id, m.id).done));
  return `<div class="card"><h3>الترتيب</h3><p class="muted">مجموع نقط كل المراجعات. الصح بـ${n(RULES.POINTS_CORRECT)} ونقط زيادة للأسرع.</p>
    <div class="board">${rows.map((r, i) => `<div class="rk ${i === 0 && r.s.pts ? 'first' : ''} ${r.m.id === member.id ? 'me' : ''}">
      <span class="pos">${n(i + 1)}</span>${avatar(r.m, 40)}
      <div class="grow"><div class="row between"><b>${esc(r.m.name)}</b><span class="pts">${n(r.s.pts)}</span></div>
        <div class="bar" style="margin:6px 0 4px"><i style="width:${Math.round(r.s.pts / max * 100)}%"></i></div>
        <div class="muted" style="font-size:13px">${meta(rCount(r.s.done), aCount(r.s.correct))}</div></div></div>`).join('')}</div></div>
    ${finished.length ? `<div class="section-t">نتيجة كل عضو في كل مراجعة</div>${finished.map(r => `<div class="card"><b>${esc(r.subjectName)} · درس ${n(r.n)}</b>
      ${room.members.map(m => ({ m, s: scoreIn(room, r.id, m.id) })).filter(x => x.s.started).sort((x, y) => y.s.pts - x.s.pts).map(x => `<div class="see">${avatar(x.m, 28)}<span class="grow">${esc(x.m.name)}</span><span class="muted">${x.s.done ? aCount(x.s.correct) + ' من ' + qCount(x.s.total) : 'بيحل'}</span><span class="pts">${n(x.s.pts)}</span></div>`).join('')}</div>`).join('')}` : ''}`;
}

/* --- شاشة حل المراجعة (بدون ما نعرض الصح أثناء الحل؛ الإجابات بتظهر بعد الخلاص) --- */
function renderRun(app, c) {
  const { room, member } = c, r = room.reviews.find(x => x.id === ui.run), a = attemptOf(room, r.id, member.id);
  const q = r.questions[a.idx], letters = ['أ', 'ب', 'ج', 'د'];
  app.innerHTML = `<div class="timer" style="justify-content:flex-start">
    ${brand()}
    <div class="kind" style="margin-top:8px">${esc(r.subjectName)} · درس ${n(r.n)} · سؤال ${n(a.idx + 1)} من ${n(r.questions.length)}</div>
    <div class="qbar"><i id="qb"></i></div>
    <div class="qtext">${esc(q.q)}</div>
    <div class="opts">${q.opts.map((o, k) => `<button class="opt" data-act="answer" data-arg="${k}"><span class="lt">${letters[k]}</span>${esc(o)}</button>`).join('')}</div>
    <div class="note2" id="tl"></div></div>`;
  bind(app);
  const paint = () => {
    const cc = ctx(); if (!cc) return;
    const x = attemptOf(cc.room, r.id, cc.id); if (!x || x.done) return render();
    if (x.idx !== a.idx) return render();
    const left = RULES.SECONDS_PER_Q * 1000 - (Date.now() - x.qStart);
    $('qb').style.width = Math.max(0, left / (RULES.SECONDS_PER_Q * 1000) * 100) + '%';
    $('tl').textContent = n(Math.max(0, Math.ceil(left / 1000))) + ' ثانية';
    if (left <= 0) ACTIONS.answer('-1'); // الوقت خلص = إجابة فاضية
  };
  paint(); tick = setInterval(paint, 200);
}

/* ============ شاشة صاحب البنك (#/bank) ============ */
function renderBank(app) {
  const bank = BankStore.read(), cov = bankCoverage(bank), b = ui.bank;
  if (!subjectOf(bank, b.sid)) { b.sid = bank.subjects[0] && bank.subjects[0].id; b.n = null; b.edit = null; }
  const subj = subjectOf(bank, b.sid), lesson = subj && lessonOf(subj, b.n);
  const qCard = lesson ? bankLessonCard(subj, lesson) : (subj ? '<div class="card empty">اختار درس من فوق أو ضيف درس جديد برقمه.</div>' : '');
  app.innerHTML = `<div class="screen"><div class="hero">${brand('لمّة · البنك')}<div class="row between"><div><small>صاحب البنك</small><h1>بنك الأسئلة</h1></div>
      <button class="btn sm" style="background:rgba(255,255,255,.14);color:#fff" data-act="gotoRooms">رجوع للغرف</button></div></div>
    <div class="pull">
      <div class="card"><h3>تغطية البنك</h3>
        <div class="stats"><div><b>${n(cov.subjects)}</b><span>${noun(cov.subjects, 'مادة', 'مادتان', 'مواد', 'مادة')}</span></div><div><b>${n(cov.lessons)}</b><span>${noun(cov.lessons, 'درس', 'درسان', 'دروس', 'درسًا')}</span></div><div><b>${n(cov.withQ)}</b><span>فيهم أسئلة</span></div><div><b>${n(cov.questions)}</b><span>${noun(cov.questions, 'سؤال', 'سؤالان', 'أسئلة', 'سؤالًا')}</span></div></div>
        <div class="bar"><i style="width:${cov.lessons ? Math.round(cov.withQ / cov.lessons * 100) : 0}%"></i></div>
        ${cov.gaps.length ? `<p class="muted">دروس لسه من غير أسئلة (${n(cov.gaps.length)}):</p><div class="gaplist">${cov.gaps.map(g => `<button class="gp" data-act="pickLesson" data-arg="${g.subject.id}|${g.n}">${esc(g.subject.name)} · درس ${n(g.n)}</button>`).join('')}</div>`
          : `<p class="muted">${cov.lessons ? 'كل الدروس فيها أسئلة.' : 'لسه مفيش دروس. اختار مادة وضيف درس برقمه.'}</p>`}</div>
      <div class="schips">${bank.subjects.map(s => `<button class="${s.id === b.sid ? 'on' : ''}" data-act="pickSubject" data-arg="${s.id}">${esc(s.name)}</button>`).join('')}<button class="add" data-act="addSubject">+ مادة</button></div>
      ${subj ? `<div class="card"><div class="row between"><h3>${esc(subj.name)}</h3><button class="btn ghost sm" data-act="addLesson">+ درس</button></div>
        <div class="lnums">${subj.lessons.length ? subj.lessons.map(l => `<button class="ln ${l.n === b.n ? 'on' : ''} ${l.questions.length ? '' : 'empty'}" data-act="pickLesson" data-arg="${subj.id}|${l.n}"><b>${n(l.n)}</b><span>${l.questions.length ? qCount(l.questions.length) : 'فاضي'}</span></button>`).join('') : '<p class="muted">مفيش دروس في المادة دي لسه.</p>'}</div></div>${qCard}
        <div class="card"><h3>استيراد وتصدير</h3><p class="muted">ضيف درس كامل من ملف CSV أو JSON (بيتضاف للمادة المختارة)، أو خد نسخة احتياطية من البنك كله.</p>
          <div class="row" style="flex-wrap:wrap;gap:8px;margin-top:10px">
            <label class="btn dark sm" style="cursor:pointer;width:auto">استيراد ملف<input type="file" accept=".csv,.json,.txt,text/csv,application/json" hidden onchange="ACTIONS.importFile(this)"></label>
            <button class="btn ghost sm" data-act="importPaste">لصق نص</button>
            <button class="btn ghost sm" data-act="exportJSON">تصدير البنك JSON</button>
            <button class="btn ghost sm" data-act="exportCSV">تصدير ${esc(subj.name)} CSV</button></div>
          <details style="margin-top:12px"><summary class="link">شكل الملف</summary><pre class="fmt">lesson,question,option1,option2,option3,option4,answer
1,نص السؤال,اختيار ١,اختيار ٢,اختيار ٣,اختيار ٤,2</pre>
            <p class="muted">answer رقم الاختيار الصح (١ إلى ٤). لو JSON: <code>{"subjects":[{"name":"..","lessons":[{"n":1,"questions":[{"q":"..","options":["..",".."," ..",".."],"answer":2}]}]}]}</code></p></details></div>` : ''}
      <div class="note">النسخة دي من غير تسجيل دخول لصاحب البنك، والبنك محفوظ على الجهاز ده (localStorage). على سيرفر حقيقي ده يتحمي بحساب. صدّر نسخة احتياطية من وقت للتاني.</div>
    </div></div>`;
  bind(app);
}
function bankLessonCard(subj, lesson) {
  const e = ui.bank.edit && lesson.questions.find(q => q.id === ui.bank.edit);
  const letters = ['أ', 'ب', 'ج', 'د'];
  return `<div class="card"><div class="row between"><h3>درس ${n(lesson.n)} · ${qCount(lesson.questions.length)}</h3>
      ${lesson.questions.length ? '' : `<button class="btn danger sm" data-act="delLesson">امسح الدرس</button>`}</div>
    ${lesson.questions.map((q, i) => `<div class="bq"><div class="row between"><b>${n(i + 1)}. ${esc(q.q)}</b><span class="row" style="gap:4px"><button class="link" data-act="editQ" data-arg="${q.id}">تعديل</button><button class="link" data-act="delQ" data-arg="${q.id}">مسح</button></span></div>
      <div class="bopts">${q.opts.map((o, k) => `<span class="${k === q.ans ? 'right' : ''}">${letters[k]}) ${esc(o)}</span>`).join('')}</div></div>`).join('')}
    <div class="qbox" id="qf" style="margin-top:12px"><b>${e ? 'تعديل السؤال' : 'سؤال جديد'}</b>
      <input type="text" id="bq" maxlength="300" placeholder="نص السؤال" value="${e ? esc(e.q) : ''}">
      ${[0, 1, 2, 3].map(k => `<label class="opt-in"><input type="radio" name="ba" value="${k}" ${e && e.ans === k ? 'checked' : ''}><input type="text" id="bo${k}" maxlength="150" placeholder="اختيار ${letters[k]}" value="${e ? esc(e.opts[k]) : ''}"></label>`).join('')}
      <p class="muted" style="margin:6px 0">علّم على الصح، أو ابدأ الاختيار الصح بنجمة <b>*</b>. Enter بينقلك للخانة اللي بعدها، وفي آخر خانة بيحفظ ويفتحلك سؤال جديد.</p>
      <div id="qerr" class="err"></div>
      <div class="row" style="gap:8px"><button class="btn primary" data-act="saveQ">${e ? 'احفظ التعديل' : 'احفظ وكمّل'}</button>${e ? '<button class="btn ghost" data-act="cancelEdit" style="width:auto">إلغاء</button>' : ''}</div></div></div>`;
}

/* ---------- ٨) الشيتات والتنبيهات ---------- */
function sheet(html) {
  closeSheet();
  const o = document.createElement('div'); o.className = 'overlay'; o.id = 'ov';
  o.innerHTML = `<div class="sheet"><div class="grab"></div>${html}</div>`;
  o.addEventListener('click', e => { if (e.target === o) closeSheet(); });
  document.body.appendChild(o); bind(o);
}
const closeSheet = () => { const o = $('ov'); if (o) o.remove(); };
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 3200); }
const ask = (title, label, value, act, type = 'text') => sheet(`<h2>${title}</h2><label class="field"><span>${label}</span><input id="sv" type="${type}" value="${esc(value)}" ${type === 'number' ? 'min="1" max="999"' : 'maxlength="40"'}></label><div id="serr" class="err"></div><button class="btn primary" data-act="${act}">تمام</button>`);

// شيت مراجعة جديدة: مادة، رقم درس (اللي فيه أسئلة بس)، ووقت
function reviewSheet() {
  const bank = BankStore.read(), subs = bank.subjects.filter(s => s.lessons.some(l => l.questions.length));
  if (!subs.length) return sheet(`<h2>مراجعة جديدة</h2><p class="muted">البنك لسه مفيهوش أسئلة. صاحب البنك لازم يدخّل أسئلة الأول.</p>`);
  sheet(`<h2>مراجعة جديدة</h2>
    <label class="field"><span>المادة</span><select id="rs" onchange="fillLessons()">${subs.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></label>
    <label class="field"><span>رقم الدرس</span><select id="rl"></select></label>
    <div class="field"><span>الميعاد</span>
      <label class="check"><input type="radio" name="rw" value="now" checked onchange="$('rt').disabled=true"><span>ابدأ دلوقتي</span></label>
      <label class="check"><input type="radio" name="rw" value="at" onchange="$('rt').disabled=false"><span>في وقت محدد</span></label>
      <input type="datetime-local" id="rt" disabled value="${localInput(Date.now() + 10 * 60000)}"></div>
    <p class="muted">كل أعضاء الغرفة هياخدوا نفس الأسئلة (لحد ${n(RULES.MAX_Q_PER_REVIEW)}) وقت ${n(RULES.SECONDS_PER_Q)} ثانية للسؤال.</p>
    <div id="rerr" class="err"></div><button class="btn primary" data-act="createReview">اعمل المراجعة</button>`);
  fillLessons();
}
function fillLessons() {
  const s = subjectOf(BankStore.read(), $('rs').value);
  $('rl').innerHTML = s.lessons.map(l => `<option value="${l.n}" ${l.questions.length ? '' : 'disabled'}>درس ${n(l.n)} — ${l.questions.length ? qCount(Math.min(l.questions.length, RULES.MAX_Q_PER_REVIEW)) : 'من غير أسئلة لسه'}</option>`).join('');
  const first = [...$('rl').options].find(o => !o.disabled); if (first) $('rl').value = first.value;
}

/* ---------- ٩) الأفعال (كل زر بيرن واحدة من دول) ---------- */
let pendingImport = null;
const ACTIONS = {
  /* --- الصفحة الأولى والغرفة --- */
  homeTab(k) { ui.home = k; render(); },
  gotoBank() { location.hash = '#/bank'; },
  gotoRooms() { location.hash = ''; },
  createRoom() {
    const name = ($('rn').value || '').trim(), mn = ($('mn').value || '').trim();
    if (!name || !mn) return ($('herr').textContent = 'اكتب اسم الغرفة واسمك.');
    const db = Store.read(); let code; do code = genCode(); while (db.rooms[code]);
    const id = uid();
    Store.createRoom({ code, name, hostId: id, created: Date.now(), members: [{ id, name: mn }], reviews: [], attempts: {} });
    Me.set(code, id); ui.tab = 'room'; render();
  },
  joinRoom() {
    const code = ($('rc').value || '').trim().toUpperCase(), mn = ($('mn').value || '').trim();
    if (!code || !mn) return ($('herr').textContent = 'اكتب الكود واسمك.');
    let id = null;
    const res = Store.mutate(code, r => {
      const same = r.members.find(m => m.name === mn);
      if (same) { id = same.id; return { ok: true }; }            // نفس الاسم = رجوع لنفس العضو
      if (r.members.length >= RULES.MAX_MEMBERS) return { ok: false, error: 'الغرفة اتملت (' + n(RULES.MAX_MEMBERS) + ' أعضاء).' };
      id = uid(); r.members.push({ id, name: mn }); return { ok: true };
    });
    if (!res.ok) return ($('herr').textContent = res.error);
    Me.set(code, id); ui.tab = 'room'; render();
  },
  copy() { navigator.clipboard && navigator.clipboard.writeText(ctx().code).then(() => toast('اتنسخ الكود')); },

  /* --- المراجعات --- */
  newReview: reviewSheet,
  createReview() {
    const c = ctx(), sid = $('rs').value, num = +$('rl').value;
    const at = document.querySelector('input[name=rw]:checked').value === 'now' ? Date.now() : new Date($('rt').value).getTime();
    if (!num) return ($('rerr').textContent = 'اختار درس فيه أسئلة.');
    if (isNaN(at) || at < Date.now() - 60000) return ($('rerr').textContent = 'الميعاد لازم يبقى دلوقتي أو بعد كده.');
    const questions = QuestionSource[QuestionSource.active].forLesson(sid, num);
    if (!questions.length) return ($('rerr').textContent = 'الدرس ده مفيهوش أسئلة.');
    const subj = subjectOf(BankStore.read(), sid);
    Store.mutate(c.code, r => { r.reviews.push({ id: uid(), subjectId: sid, subjectName: subj.name, n: num, at, by: c.id, questions }); });
    closeSheet(); ui.tab = 'reviews'; render(); toast('اتعملت المراجعة');
  },
  startReview(rid) {
    const c = ctx();
    Store.mutate(c.code, r => {
      const rv = r.reviews.find(x => x.id === rid); if (!rv || !isOpen(rv)) return;
      r.attempts[rid] = r.attempts[rid] || {};
      if (!r.attempts[rid][c.id]) r.attempts[rid][c.id] = { idx: 0, qStart: Date.now(), answers: {}, done: false };
    });
    ui.run = rid; render();
  },
  answer(k) {
    const c = ctx(); k = +k;
    Store.mutate(c.code, r => {
      const rv = r.reviews.find(x => x.id === ui.run), a = r.attempts[rv.id][c.id]; if (a.done) return;
      const q = rv.questions[a.idx], ms = Math.min(RULES.SECONDS_PER_Q * 1000, Date.now() - a.qStart), ok = k === q.ans;
      a.answers[q.id] = { choice: k, ms, correct: ok, pts: pointsFor(ok, ms) };
      a.idx++; a.qStart = Date.now(); if (a.idx >= rv.questions.length) a.done = true;
    });
    const a = attemptOf(Store.read().rooms[c.code], ui.run, c.id);
    if (a.done) { ui.view = ui.run; ui.run = null; ui.tab = 'reviews'; }
    render();
  },
  result(rid) { ui.view = rid; render(); window.scrollTo(0, 0); },
  backReviews() { ui.view = null; render(); },

  /* --- البنك --- */
  pickSubject(id) { ui.bank = { sid: id, n: null, edit: null }; render(); },
  pickLesson(arg) { const [sid, num] = arg.split('|'); ui.bank = { sid, n: +num, edit: null }; render(); },
  addSubject() { ask('مادة جديدة', 'اسم المادة', '', 'saveSubject'); },
  saveSubject() {
    const v = ($('sv').value || '').trim(); if (!v) return ($('serr').textContent = 'اكتب اسم المادة.');
    let id; const r = BankStore.mutate(b => { if (b.subjects.some(s => s.name === v)) return { ok: false, error: 'المادة دي موجودة.' }; b.subjects.push({ id: id = uid(), name: v, lessons: [] }); });
    if (!r.ok) return ($('serr').textContent = r.error);
    closeSheet(); ui.bank = { sid: id, n: null, edit: null }; render();
  },
  addLesson() {
    const s = subjectOf(BankStore.read(), ui.bank.sid), next = (s.lessons.reduce((m, l) => Math.max(m, l.n), 0)) + 1;
    ask('درس جديد', 'رقم الدرس', next, 'saveLesson', 'number');
  },
  saveLesson() {
    const num = parseInt($('sv').value, 10); if (!(num >= 1)) return ($('serr').textContent = 'اكتب رقم صحيح من ١ فوق.');
    BankStore.mutate(b => { ensureLesson(subjectOf(b, ui.bank.sid), num); });
    closeSheet(); ui.bank.n = num; ui.bank.edit = null; render();
  },
  delLesson() {
    if (!confirm('تمسح الدرس الفاضي ده؟')) return;
    BankStore.mutate(b => { const s = subjectOf(b, ui.bank.sid); s.lessons = s.lessons.filter(l => l.n !== ui.bank.n); });
    ui.bank.n = null; render();
  },
  editQ(id) { ui.bank.edit = id; render(); window.scrollTo(0, document.body.scrollHeight); },
  cancelEdit() { ui.bank.edit = null; render(); },
  delQ(id) {
    if (!confirm('تمسح السؤال ده؟')) return;
    BankStore.mutate(b => { const l = lessonOf(subjectOf(b, ui.bank.sid), ui.bank.n); l.questions = l.questions.filter(q => q.id !== id); });
    ui.bank.edit = null; render();
  },
  saveQ() {
    const q = ($('bq').value || '').trim();
    let opts = [0, 1, 2, 3].map(k => ($('bo' + k).value || '').trim()), ans = document.querySelector('input[name=ba]:checked');
    let star = opts.findIndex(o => o.startsWith('*'));
    if (star >= 0) { opts = opts.map(o => o.replace(/^\*\s*/, '')); ans = { value: star }; }   // النجمة = الإجابة الصح
    if (!q || opts.some(o => !o)) return ($('qerr').textContent = 'اكتب السؤال والأربع اختيارات.');
    if (!ans) return ($('qerr').textContent = 'علّم على الاختيار الصح.');
    const b = ui.bank, editId = b.edit;
    BankStore.mutate(bank => {
      const l = lessonOf(subjectOf(bank, b.sid), b.n);
      if (editId) { const e = l.questions.find(x => x.id === editId); Object.assign(e, { q, opts, ans: +ans.value }); }
      else l.questions.push({ id: uid(), q, opts, ans: +ans.value });
    });
    b.edit = null; render(); const f = $('bq'); if (f) f.focus();                               // جاهز للسؤال اللي بعده
  },
  /* استيراد: خطوتين (معاينة ثم تأكيد) */
  importFile(input) { const f = input.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = () => previewImport(String(rd.result), f.name); rd.readAsText(f); input.value = ''; },
  importPaste() { sheet(`<h2>لصق نص</h2><p class="muted">الصق محتوى CSV أو JSON.</p><textarea id="pt" rows="8" style="width:100%;border:1.5px solid var(--line);border-radius:14px;padding:10px;direction:ltr;font-family:monospace"></textarea><button class="btn primary" data-act="importPasteGo" style="margin-top:10px">معاينة</button>`); },
  importPasteGo() { const t = $('pt').value; closeSheet(); previewImport(t, ''); },
  confirmImport() {
    const p = pendingImport; let res;
    BankStore.mutate(b => { res = applyImport(b, p.items, ui.bank.sid); });
    closeSheet(); render(); toast(`اتضاف ${qCount(res.added)} في ${lCount(res.lessons)}${res.dup ? ' (اتخطّى ' + n(res.dup) + ' مكرر)' : ''}`);
  },
  exportJSON() { download('bank-' + new Date().toISOString().slice(0, 10) + '.json', exportJSON(BankStore.read()), 'application/json'); },
  exportCSV() { const s = subjectOf(BankStore.read(), ui.bank.sid); download('bank-' + s.name + '.csv', exportCSV(s), 'text/csv'); }
};
function previewImport(text, name) {
  const { items, errors } = parseImport(text, name);
  pendingImport = { items };
  const lessons = new Set(items.map(i => (i.subjectName || '') + ':' + i.n)).size;
  const subj = subjectOf(BankStore.read(), ui.bank.sid);
  sheet(`<h2>معاينة الاستيراد</h2>
    <p>هيتضاف <b>${qCount(items.length)}</b> في <b>${lCount(lessons)}</b>${items.some(i => i.subjectName) ? ' (المواد من الملف نفسه)' : ` لمادة <b>${esc(subj ? subj.name : '')}</b>`}.</p>
    ${errors.length ? `<div class="restart"><b>${n(errors.length)} سطر فيهم مشكلة وهيتخطّوا:</b>${errors.slice(0, 6).map(e => esc(e)).join('<br>')}${errors.length > 6 ? '<br>…' : ''}</div>` : ''}
    ${items.length ? '<button class="btn primary" data-act="confirmImport">أضف للبنك</button>' : '<p class="muted">مفيش حاجة سليمة تتضاف.</p>'}`);
}

/* ---------- ١٠) التشغيل والتزامن بين التبويبات ---------- */
// لما تبويب تاني يكتب، بنعيد الرسم. بس لو أنا بكتب في خانة، بنأجّل لحد ما أخلص (علشان منمسحش كلامي).
function softRender() {
  const c = ctx();
  if (ui.run && c && !(attemptOf(c.room, ui.run, c.id) || { done: true }).done) return; // وأنا بحل كويز مفيش داعي
  if (isTyping()) { ui.pending = true; return; }
  if ($('ov')) return;
  render();
}
Store.onChange(softRender); BankStore.onChange(softRender);
document.addEventListener('focusout', () => setTimeout(() => { if (ui.pending && !isTyping()) { ui.pending = false; if (!$('ov')) render(); } }, 50));
// Enter في نموذج السؤال: ينقل للخانة اللي بعدها، وفي آخر خانة يحفظ
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' || !$('qf')) return;
  const ids = ['bq', 'bo0', 'bo1', 'bo2', 'bo3'], i = ids.indexOf(e.target.id);
  if (i < 0) return; e.preventDefault();
  if (i < 4) $(ids[i + 1]).focus(); else ACTIONS.saveQ();
});
window.addEventListener('hashchange', render);
render();
