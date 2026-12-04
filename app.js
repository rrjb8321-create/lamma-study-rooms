/* =====================================================================
   لمّة — غرف مذاكرة تنافسية.
   موقع واحد: الطالب بيعمل غرفة (أو يدخل بكود)، الشلة ترفع PDF واحد،
   كل واحد ياخد درس ويكتب ٣ أسئلة، وبعدين كويز متبادل وترتيب ونواقص.

   الملف مقسّم لأجزاء. أهم جزئين اتعملوا عشان يتبدلوا بعدين من غير ما نعيد الكتابة:
     (أ) Store             = المكان الوحيد اللي بتتقرا وبتتكتب منه حالة الغرفة.
                             النسخة دي localStorage. السيرفر بعدين يحل محلها هنا بس.
     (ب) QuestionSources   = المكان الوحيد اللي منه بتيجي الأسئلة.
                             النسخة دي: أسئلة كتبها الأعضاء. ذكاء اصطناعي بعدين يتضاف هنا.
   ===================================================================== */
'use strict';

/* ---------- ١) الثوابت (أي رقم في الموقع هنا) ---------- */
const RULES = {
  MAX_MEMBERS: 10,        // أقصى عدد أعضاء في الغرفة
  QUESTIONS_PER_LESSON: 3,// كل عضو بيكتب ٣ أسئلة لدرسه
  SECONDS_PER_Q: 30,      // وقت السؤال في الكويز
  POINTS_CORRECT: 100,    // نقط الإجابة الصح
  POINTS_SPEED_MAX: 50,   // أقصى نقط سرعة (بتقل كل ما الوقت يعدي)
  POINTS_PER_WRITTEN: 10, // نقط على كل سؤال كتبته
  MAX_LESSONS: 40,        // أقصى عدد دروس بنطلعها من الملف
  MAX_PAGES: 300,         // أقصى عدد صفحات بنقراه
  FEEDBACK_MS: 1400       // بنفضل نعرض الإجابة الصح قد إيه قبل السؤال اللي بعده
};
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // من غير حروف بتتلخبط (O/0 و I/1)

/* ---------- ٢) دوال مساعدة ---------- */
const $ = id => document.getElementById(id);
const n = x => Number(x).toLocaleString('ar-EG');                     // أرقام عربية
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const genCode = () => Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
// لون ثابت لكل عضو من اسمه (عشان الدايرة تبقى نفس اللون في كل مكان)
const COLORS = ['#10b981', '#3b82f6', '#f59e0b', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
const colorOf = id => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length];
// ترتيب ثابت (مش عشوائي حقيقي) علشان نفس العضو يشوف نفس ترتيب الأسئلة لو فتح الصفحة تاني
const seedKey = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/* ---------- (أ) Store: قراءة وكتابة حالة كل الغرف ----------
   الشكل: { rooms: { CODE: room } }
   عشان نركّب سيرفر بعدين: اعمل كائن بنفس الدوال الأربعة دي (read, write, mutate, onChange)
   وبدّل Store بيه. باقي الموقع مبيعرفش حاجة عن localStorage. */
const Store = {
  KEY: 'lamma-v1',
  read() { try { return JSON.parse(localStorage.getItem(this.KEY)) || { rooms: {} }; } catch (e) { return { rooms: {} }; } },
  write(db) { localStorage.setItem(this.KEY, JSON.stringify(db)); },
  // بنقرا أحدث نسخة، نعدّل عليها، نكتب. كده لو تبويبين كتبوا في نفس اللحظة مفيش حد بيمسح التاني.
  mutate(code, fn) {
    const db = this.read(), room = db.rooms[code];
    if (!room) return { ok: false, error: 'الغرفة دي مش موجودة' };
    const res = fn(room) || { ok: true };
    this.write(db);
    return res;
  },
  createRoom(room) { const db = this.read(); db.rooms[room.code] = room; this.write(db); },
  // الحدث ده بيتبعت للتبويبات التانية لما تبويب يكتب في localStorage (ده اللي بيخلي التبويبات تتكلم مع بعض)
  onChange(cb) { window.addEventListener('storage', e => { if (e.key === this.KEY) cb(); }); }
};

/* ---------- (ب) QuestionSources: مصدر الأسئلة ----------
   كل مصدر عنده forMember(room, memberId) ويرجّع قايمة أسئلة الكويز الخاص بالعضو ده.
   دلوقتي مصدر واحد "manual" (أسئلة الأعضاء). مصدر ذكاء اصطناعي بعدين يتحط جنبه
   من غير ما نغيّر الكويز نفسه: الكويز بيسأل QuestionSources.active وبس. */
const QuestionSources = {
  manual: {
    label: 'أسئلة الأعضاء',
    // كويز العضو = أسئلة كل الناس ما عدا أسئلته هو، مترتبة ترتيب ثابت ليه
    forMember(room, memberId) {
      return room.questions.filter(q => q.authorId !== memberId)
        .sort((a, b) => seedKey(memberId + a.id) - seedKey(memberId + b.id));
    }
  },
  active: 'manual'
};

/* ---------- ٣) منطق الغرفة (دوال صافية: بتاخد غرفة وبترجّع نتيجة) ---------- */
const memberOf = (room, id) => room.members.find(m => m.id === id);
const questionsOf = (room, lessonId) => room.questions.filter(q => q.lessonId === lessonId);

// النواقص: الدروس اللي مفيش ولا سؤال اتكتب ليها من أي حد في الغرفة
function gapsOf(room) { return room.lessons.filter(l => questionsOf(room, l.id).length === 0); }

// نقط عضو = نقط الكويز بتاعه + نقط الأسئلة اللي كتبها
function scoreOf(room, memberId) {
  const att = room.attempts[memberId];
  const quiz = att ? Object.values(att.answers).reduce((s, a) => s + a.pts, 0) : 0;
  const written = room.questions.filter(q => q.authorId === memberId).length;
  const correct = att ? Object.values(att.answers).filter(a => a.correct).length : 0;
  return { quiz, written, writtenPts: written * RULES.POINTS_PER_WRITTEN, total: quiz + written * RULES.POINTS_PER_WRITTEN, correct, answered: att ? Object.keys(att.answers).length : 0 };
}
// نقط سؤال واحد: صح = ١٠٠ + سرعة (٥٠ لو جاوب فورًا، وبتقل لحد صفر عند آخر ثانية)
function pointsFor(correct, ms) {
  if (!correct) return 0;
  const left = Math.max(0, 1 - ms / (RULES.SECONDS_PER_Q * 1000));
  return RULES.POINTS_CORRECT + Math.round(RULES.POINTS_SPEED_MAX * left);
}
// ينفع نفتح الكويز لما يكون فيه أسئلة من ٢ أعضاء على الأقل (علشان كل واحد يلاقي أسئلة من غيره)
function canOpenQuiz(room) { return new Set(room.questions.map(q => q.authorId)).size >= 2; }

/* ---------- ٤) استخراج الدروس من الـPDF (pdf.js في المتصفح) ---------- */
// الـworker لازم يبقى من نفس الموقع، فبنحمّله من الـCDN ونعمله Blob محلي (قبل أول قراية)
const WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
let workerReady = null;
function prepareWorker() {
  if (!workerReady) workerReady = fetch(WORKER_URL).then(r => r.blob())
    .then(b => { pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(b); });
  return workerReady;
}

const HEAD_WORDS = /^(الدرس|الفصل|الوحدة|الباب|المحور|Chapter|Lesson|Unit|Section)(\s|\d|:|$)/i;
const arabicRatio = s => { const a = (s.match(/[\u0600-\u06FF\uFB50-\uFDFF\uFE70-\uFEFF]/g) || []).length; return a / Math.max(1, s.replace(/\s/g, '').length); };

// بيرجّع { lessons:[{id,title,page,excerpt}], fallback:bool, pages:n }
async function extractLessons(file, onProgress) {
  await prepareWorker();
  const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages = Math.min(pdf.numPages, RULES.MAX_PAGES);
  const lines = []; // كل سطر: { text, size, page }
  for (let p = 1; p <= pages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    const rows = [];
    // بنجمّع القطع اللي على نفس الارتفاع (y) في سطر واحد. القطعة ممكن تبقى كلمة أو حرف واحد (حسب الملف).
    for (const it of tc.items) {
      if (!it.str) continue;
      const y = it.transform[5], size = Math.abs(it.transform[3]) || it.height || 10;
      let row = rows.find(r => Math.abs(r.y - y) <= Math.max(2, size * 0.35));
      if (!row) rows.push(row = { y, size: 0, items: [] });
      row.items.push({ x: it.transform[4], w: it.width || 0, s: it.str });
      if (it.str.trim()) row.size = Math.max(row.size, size);
    }
    rows.sort((a, b) => b.y - a.y); // من فوق لتحت
    for (const r of rows) {
      if (!r.size) continue; // سطر كله مسافات
      // عربي بيتكتب من اليمين: بنرتّب بالـx من الأكبر للأصغر. إنجليزي العكس.
      const rtl = arabicRatio(r.items.map(i => i.s).join('')) > 0.5;
      r.items.sort((a, b) => rtl ? b.x - a.x : a.x - b.x);
      let text = '', prev = null;
      for (const i of r.items) {
        // لو بين القطعتين فراغ واضح ومفيش مسافة أصلاً، بنحط مسافة
        if (prev) {
          const gap = rtl ? prev.x - (i.x + i.w) : i.x - (prev.x + prev.w);
          if (gap > r.size * 0.2 && !/\s$/.test(text) && !/^\s/.test(i.s)) text += ' ';
        }
        text += i.s; prev = i;
      }
      text = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
      if (text) lines.push({ text, size: r.size, page: p });
    }
    if (onProgress) onProgress(p, pages);
  }
  if (!lines.length) throw new Error('NO_TEXT');

  // حجم الخط "العادي" = الوسيط حسب عدد الحروف. العنوان = أكبر منه بوضوح.
  const bySize = {};
  lines.forEach(l => { const k = Math.round(l.size * 2) / 2; bySize[k] = (bySize[k] || 0) + l.text.length; });
  const total = Object.values(bySize).reduce((a, b) => a + b, 0);
  let acc = 0, body = 12;
  for (const k of Object.keys(bySize).map(Number).sort((a, b) => a - b)) { acc += bySize[k]; if (acc >= total / 2) { body = k; break; } }

  const isHead = l => l.text.length <= 100 && /[\p{L}\p{N}]/u.test(l.text) &&
    (l.size >= body * 1.18 || (HEAD_WORDS.test(l.text) && l.text.length <= 80 && l.size >= body * 0.95));

  let lessons = [], cur = null, lastHeadIdx = -9;
  lines.forEach((l, i) => {
    if (isHead(l)) {
      // عنوانين ورا بعض = عنوان واحد على سطرين
      if (cur && i === lastHeadIdx + 1 && cur.body === 0 && l.page === cur.page) cur.title += ' ' + l.text;
      else lessons.push(cur = { title: l.text, page: l.page, body: 0, excerpt: '' });
      lastHeadIdx = i;
    } else if (cur) {
      cur.body += l.text.length;
      if (cur.excerpt.length < 160) cur.excerpt += (cur.excerpt ? ' ' : '') + l.text;
    }
  });
  // العناوين اللي من غير كلام تحتيها (فهرس أو صفحة غلاف) بنشيلها
  lessons = lessons.filter(l => l.body >= 20).slice(0, RULES.MAX_LESSONS);

  let fallback = false;
  if (lessons.length < 2) {
    // مفيش عناوين واضحة: بنقسّم بالصفحات ونقول ده للمستخدم صراحة
    fallback = true;
    const step = Math.max(1, Math.ceil(pages / 8));
    lessons = [];
    for (let s = 1; s <= pages; s += step) {
      const e = Math.min(pages, s + step - 1);
      const txt = lines.filter(l => l.page >= s && l.page <= e).map(l => l.text).join(' ');
      if (txt.length >= 20) lessons.push({ title: `الصفحات ${n(s)}–${n(e)}`, page: s, body: txt.length, excerpt: txt.slice(0, 160) });
    }
  }
  return { lessons: lessons.map(l => ({ id: uid(), title: l.title, page: l.page, excerpt: l.excerpt.slice(0, 160) })), fallback, pages };
}

/* ---------- ٥) هويّتي في التبويب ده ----------
   sessionStorage خاص بكل تبويب: فكل تبويب = طالب مختلف. ده اللي بيخلّي ٣ تبويبات = ٣ طلبة. */
const Me = {
  get() { try { return JSON.parse(sessionStorage.getItem('lamma-me')); } catch (e) { return null; } },
  set(code, id) { sessionStorage.setItem('lamma-me', JSON.stringify({ code, id })); },
  clear() { sessionStorage.removeItem('lamma-me'); }
};
function ctx() { // الغرفة والعضو الحاليين (أو null لو مفيش)
  const me = Me.get(); if (!me) return null;
  const room = Store.read().rooms[me.code];
  const member = room && memberOf(room, me.id);
  if (!member) { Me.clear(); return null; }
  return { room, member, code: me.code, id: me.id };
}

/* ---------- ٦) حالة العرض (مش بتتحفظ) ---------- */
let ui = { tab: 'room', openLesson: null, fb: null, pending: false, home: 'create' };
let tick = null;

/* ---------- ٧) الرسم ---------- */
const ic = {
  room: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/></svg>',
  quiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M9 2h6"/></svg>',
  board: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3"/></svg>',
  logo: '<svg viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="9" r="3"/><circle cx="16" cy="9" r="3"/><path d="M3 20c0-3 2.2-5 5-5s5 2 5 5M11 20c0-3 2.2-5 5-5s5 2 5 5"/></svg>'
};
// سطر معلومات: كل جزء في span لوحده علشان الأرقام العربي ميتلخبطش مع الاتجاه
const meta = (...p) => `<span class="meta">${p.filter(Boolean).map(x => `<span>${x}</span>`).join('')}</span>`;
const brand = (t = 'لمّة') => `<div class="brand"><span class="logo">${ic.logo}</span>${t}</div>`;
const avatar = (m, s = 36) => `<span class="av" style="width:${s}px;height:${s}px;background:${colorOf(m.id)};font-size:${s * 0.45}px">${esc([...m.name][0] || '؟')}</span>`;

function render() {
  clearInterval(tick);
  const app = $('app'), c = ctx();
  if (!c) return renderHome(app);
  const { room, member } = c;
  // لو الكويز شغال في التبويب ده: شاشة كاملة من غير تنقل
  const att = room.attempts[member.id];
  if (ui.tab === 'quiz' && att && !att.done && room.quizOpen) return renderQuizRun(app, c);

  const body = { room: viewRoom, questions: viewQuestions, quiz: viewQuiz, board: viewBoard }[ui.tab](c);
  const tabs = [['room', 'الغرفة', ic.room], ['questions', 'أسئلتي', ic.edit], ['quiz', 'الكويز', ic.quiz], ['board', 'الترتيب', ic.board]];
  app.innerHTML = `<div class="screen">
      <div class="hero">${brand()}
        <div class="row between"><div><small>غرفة</small><h1>${esc(room.name)}</h1></div>
          <div class="who">${avatar(member, 40)}<span>${esc(member.name)}</span></div></div></div>
      <div class="pull">${body}</div></div>
    <nav class="nav">${tabs.map(([k, l, i]) => `<button class="${ui.tab === k ? 'on' : ''}" data-tab="${k}">${i}${l}</button>`).join('')}</nav>`;
  app.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { ui.tab = b.dataset.tab; render(); window.scrollTo(0, 0); });
  bind(app);
}
function bind(root) { root.querySelectorAll('[data-act]').forEach(el => { el.onclick = () => ACTIONS[el.dataset.act](el.dataset.arg, el); }); }

/* --- الصفحة الأولى: عمل غرفة / دخول بكود --- */
function renderHome(app) {
  const create = ui.home === 'create';
  app.innerHTML = `<div class="welcome">
    <div style="padding-top:26px">${brand()}</div>
    <div class="big">ذاكروا مع بعض.<br>اكتشفوا اللي فاتكم.</div>
    <p>ارفعوا ملف واحد، وكل واحد ياخد درس ويكتب ٣ أسئلة. بعدين كل واحد يتحدى التاني بأسئلة صحابه، والموقع يوريكم الدروس اللي محدش فيكم غطّاها.</p>
    <div class="tog"><button class="${create ? 'on' : ''}" data-act="homeTab" data-arg="create">اعمل غرفة</button><button class="${create ? '' : 'on'}" data-act="homeTab" data-arg="join">ادخل بكود</button></div>
    ${create ? `<label class="field"><span class="wl">اسم الغرفة</span><input id="rn" type="text" maxlength="30" placeholder="مثلاً: شلة الفيزياء"></label>`
             : `<label class="field"><span class="wl">كود الغرفة</span><input id="rc" type="text" maxlength="5" placeholder="٥ حروف" style="letter-spacing:6px;text-align:center;direction:ltr;text-transform:uppercase"></label>`}
    <label class="field"><span class="wl">اسمك</span><input id="mn" type="text" maxlength="20" placeholder="مثلاً: فارس"></label>
    <div id="herr" class="err" style="color:#ffb4a8"></div>
    <button class="btn primary" data-act="${create ? 'createRoom' : 'joinRoom'}" style="margin-top:10px">${create ? 'اعمل الغرفة' : 'ادخل'}</button>
    <div class="demo">
      <b>تجربة على جهاز واحد</b>
      افتح الموقع ده في ٣ تبويبات. كل تبويب هيبقى طالب مختلف، وهيشوفوا بعض فعلاً. الغرف بين أجهزة مختلفة محتاجة سيرفر، وده الخطوة الجاية.
    </div></div>`;
  bind(app);
}

/* --- تبويب الغرفة --- */
function viewRoom({ room, member }) {
  const gaps = gapsOf(room), total = room.lessons.length;
  const covered = total - gaps.length;
  const canEdit = room.lessons.length && !room.quizOpen && (member.id === room.hostId || member.id === room.pdfBy);
  const pdfCard = !total
    ? `<div class="card"><h3>ارفع ملف المذاكرة</h3><p class="muted">أي حد في الغرفة يرفع الـPDF اللي هتذاكروه. الموقع بيقراه في متصفحك ومبيبعتوش لأي مكان، وبيقسّمه دروس من العناوين اللي فيه.</p>
        <label class="btn dark" style="margin-top:12px;cursor:pointer"><input id="pdf" type="file" accept="application/pdf" hidden onchange="ACTIONS.pdf(this)">اختار ملف PDF</label>
        <div id="pdfmsg" class="muted" style="margin-top:10px"></div></div>`
    : `<div class="card"><div class="row between"><div><h3>${esc(room.pdfName)}</h3><p class="muted">${meta(n(total) + ' درس', 'رفعه ' + esc((memberOf(room, room.pdfBy) || { name: '؟' }).name))}</p></div>
        ${canEdit ? '<button class="btn ghost sm" data-act="editLessons">عدّل الدروس</button>' : ''}</div></div>`;
  const gapCard = !total ? '' : `<div class="card gapcard">
      <div class="row between"><h3>النواقص</h3><span class="chip ${gaps.length ? 'stale' : 'ok'}">${gaps.length ? n(gaps.length) + ' من ' + n(total) : 'متغطّي كله'}</span></div>
      <div class="bar"><i style="width:${total ? Math.round(covered / total * 100) : 0}%"></i></div>
      <p class="muted">${n(covered)} من ${n(total)} درس فيه أسئلة.</p>
      ${gaps.length ? `<p style="margin:10px 0 6px;font-weight:600">دروس مفيش حد كتب ليها سؤال:</p>
        ${gaps.map(g => { const by = room.claims[g.id]; return `<div class="gap"><span>${esc(g.title)}</span>${by ? '<em>متحجوز ولسه من غير أسئلة</em>' : ''}</div>`; }).join('')}
        <p class="muted" style="margin-top:8px">ده مش تقصير من حد. ده بس اللي الغرفة كلها عدّت عليه من غير ما تاخد بالها.</p>`
        : '<p class="muted" style="margin-top:8px">كل درس عليه سؤال واحد على الأقل. عاش.</p>'}</div>`;
  return `<div class="card"><div class="row between"><div><small class="muted">كود الغرفة</small><div class="code">${room.code}</div></div>
      <button class="btn ghost sm" data-act="copy">انسخ</button></div>
      <p class="muted">ابعته لصحابك. الغرفة بتسع ${n(RULES.MAX_MEMBERS)} أعضاء.</p></div>
    <div class="card"><div class="row between"><h3>الأعضاء</h3><span class="chip new">${n(room.members.length)} من ${n(RULES.MAX_MEMBERS)}</span></div>
      <div class="members">${room.members.map(m => {
        const q = room.questions.filter(x => x.authorId === m.id).length;
        return `<div class="mrow">${avatar(m)}<span class="grow"><b>${esc(m.name)}</b>${m.id === room.hostId ? ' <small class="muted">· صاحب الغرفة</small>' : ''}</span><span class="muted">${q ? n(q) + ' أسئلة' : 'لسه'}</span></div>`;
      }).join('')}</div></div>
    ${pdfCard}${gapCard}
    <div class="note">النسخة دي بتجمع التبويبات على جهاز واحد (localStorage). الغرف الحقيقية بين أجهزة مختلفة محتاجة سيرفر، وده الخطوة الجاية.</div>`;
}

/* --- تبويب أسئلتي: حجز درس وكتابة ٣ أسئلة --- */
function viewQuestions({ room, member }) {
  if (!room.lessons.length) return `<div class="card empty">ارفعوا الملف الأول من تبويب «الغرفة»، وبعدين كل واحد ياخد درس.</div>`;
  const myClaim = Object.keys(room.claims).find(k => room.claims[k] === member.id);
  const locked = room.quizOpen;
  return `${locked ? '<div class="restart"><b>الكويز اتفتح.</b>الأسئلة اتقفلت علشان الكل يتحدى بنفس الأسئلة.</div>' : `<p class="muted" style="margin:0 4px 12px">خد درس واحد واكتب عنه ${n(RULES.QUESTIONS_PER_LESSON)} أسئلة. تقدر تغيّر الدرس قبل ما الكويز يتفتح.</p>`}
    ${room.lessons.map(l => {
      const by = room.claims[l.id], mine = by === member.id, qs = questionsOf(room, l.id), bm = by && memberOf(room, by);
      const open = mine && !locked;
      return `<div class="card lesson ${mine ? 'mine' : ''}">
        <div class="row between"><div class="grow"><b>${esc(l.title)}</b><div class="muted">${meta('صفحة ' + n(l.page), qs.length ? n(qs.length) + ' أسئلة' : '')}</div></div>
          ${mine ? '<span class="chip ok">درسك</span>' : bm ? `<span class="chip new">${esc(bm.name)}</span>` : (locked ? '' : `<button class="btn dark sm" data-act="claim" data-arg="${l.id}">هاخده</button>`)}</div>
        ${open ? lessonForm(room, l, member) : ''}</div>`;
    }).join('')}`;
}
function lessonForm(room, lesson, member) {
  const mine = room.questions.filter(q => q.lessonId === lesson.id && q.authorId === member.id);
  const letters = ['أ', 'ب', 'ج', 'د'];
  let h = `<div class="qform" id="qf" data-lesson="${lesson.id}"><p class="muted" style="margin:10px 0">اكتب السؤال، وأربع اختيارات، وعلّم على الصح.</p>`;
  for (let i = 0; i < RULES.QUESTIONS_PER_LESSON; i++) {
    const q = mine[i];
    h += `<div class="qbox"><b>سؤال ${n(i + 1)}</b>
      <input type="text" id="q${i}" maxlength="200" placeholder="نص السؤال" value="${q ? esc(q.q) : ''}">
      ${letters.map((L, k) => `<label class="opt-in"><input type="radio" name="a${i}" value="${k}" ${q && q.ans === k ? 'checked' : ''}><input type="text" id="o${i}_${k}" maxlength="120" placeholder="اختيار ${L}" value="${q ? esc(q.opts[k]) : ''}"></label>`).join('')}</div>`;
  }
  return h + `<div id="qerr" class="err"></div><button class="btn primary" data-act="saveQs" style="margin-top:10px">احفظ أسئلتي</button></div>`;
}

/* --- تبويب الكويز --- */
function viewQuiz({ room, member }) {
  const att = room.attempts[member.id], host = member.id === room.hostId;
  if (!room.quizOpen) {
    const ok = canOpenQuiz(room);
    return `<div class="card"><h3>الكويز</h3><p class="muted">كل واحد بياخد أسئلة صحابه بس، ${n(RULES.SECONDS_PER_Q)} ثانية للسؤال. كل ما جاوبت أسرع نقطك أكتر.</p>
      <p style="margin:10px 0"><b>${n(new Set(room.questions.map(q => q.authorId)).size)}</b> من الأعضاء كتبوا أسئلة. محتاجين ٢ على الأقل.</p>
      ${host ? `<button class="btn primary" data-act="openQuiz" ${ok ? '' : 'disabled style="opacity:.5"'}>افتح الكويز للكل</button>` : '<p class="muted">صاحب الغرفة هو اللي بيفتح الكويز.</p>'}</div>`;
  }
  const pool = QuestionSources[QuestionSources.active].forMember(room, member.id);
  if (!att) {
    return `<div class="card"><h3>الكويز اتفتح</h3><p class="muted">هتحل ${n(pool.length)} سؤال من أسئلة صحابك. جاهز؟</p>
      ${pool.length ? '<button class="btn primary" data-act="startQuiz" style="margin-top:12px">ابدأ</button>' : '<p class="muted">لسه مفيش أسئلة من حد غيرك.</p>'}</div>`;
  }
  const s = scoreOf(room, member.id), mine = room.questions.filter(q => q.authorId === member.id);
  return `<div class="card rec"><span class="tag">خلصت</span><div class="name" style="font-size:36px">${n(s.quiz)} نقطة</div>
      <p class="muted">${n(s.correct)} إجابة صح من ${n(s.answered)}. شوف ترتيبك في تبويب «الترتيب».</p></div>
    ${mine.length ? `<div class="card"><h3>أسئلتك عند صحابك</h3>${mine.map(q => {
      const got = room.members.filter(m => room.attempts[m.id] && room.attempts[m.id].answers[q.id]);
      const right = got.filter(m => room.attempts[m.id].answers[q.id].correct).length;
      return `<div class="see"><span class="grow">${esc(q.q)}</span><span class="chip ${got.length && right < got.length ? 'stale' : 'ok'}">${n(right)}/${n(got.length)} صح</span></div>`;
    }).join('')}</div>` : ''}`;
}

/* شاشة حل الكويز (شاشة كاملة) */
function renderQuizRun(app, c) {
  const { room, member } = c, att = room.attempts[member.id];
  const pool = att.qids.map(id => room.questions.find(q => q.id === id)).filter(Boolean);
  const q = pool[att.idx];
  const answered = q && att.answers[q.id];
  const letters = ['أ', 'ب', 'ج', 'د'];
  app.innerHTML = `<div class="timer" style="justify-content:flex-start">
    ${brand()}
    <div class="kind" style="margin-top:8px">سؤال ${n(att.idx + 1)} من ${n(pool.length)} · ${esc(room.name)}</div>
    <div class="qbar"><i id="qb"></i></div>
    <div class="qtext">${esc(q.q)}</div>
    <div class="opts">${q.opts.map((o, k) => `<button class="opt ${answered ? (k === q.ans ? 'right' : (answered.choice === k ? 'wrong' : '')) : ''}" ${answered ? 'disabled' : `data-act="answer" data-arg="${k}"`}><span class="lt">${letters[k]}</span>${esc(o)}</button>`).join('')}</div>
    <div id="qmsg" class="note2">${answered ? (answered.choice === -1 ? 'الوقت خلص' : answered.correct ? 'صح! +' + n(answered.pts) : 'غلط. الصح اتعلّم بالأخضر') : '&nbsp;'}</div></div>`;
  bind(app);
  const paint = () => {
    const cc = ctx(); if (!cc) return;
    const a = cc.room.attempts[cc.member.id]; if (!a || a.done) return render();
    const qq = a.qids[a.idx];
    // لو السؤال اتجاوب: لما وقت العرض يخلص ننقل للي بعده
    if (a.answers[qq]) { if (!ui.fb || Date.now() >= ui.fb) next(); return; }
    const left = RULES.SECONDS_PER_Q * 1000 - (Date.now() - a.qStart);
    $('qb').style.width = Math.max(0, left / (RULES.SECONDS_PER_Q * 1000) * 100) + '%';
    if (left <= 0) ACTIONS.answer('-1');
  };
  if (answered && !ui.fb) ui.fb = Date.now() + RULES.FEEDBACK_MS;
  paint(); tick = setInterval(paint, 200);
}
function next() {
  const c = ctx(); ui.fb = null;
  Store.mutate(c.code, r => {
    const a = r.attempts[c.id]; a.idx++; a.qStart = Date.now();
    if (a.idx >= a.qids.length) a.done = true;
  });
  render();
}

/* --- تبويب الترتيب --- */
function viewBoard({ room, member }) {
  const rows = room.members.map(m => ({ m, s: scoreOf(room, m.id), att: room.attempts[m.id] }))
    .sort((a, b) => b.s.total - a.s.total || a.m.name.localeCompare(b.m.name, 'ar'));
  const max = Math.max(1, ...rows.map(r => r.s.total));
  return `<div class="card"><h3>الترتيب</h3><p class="muted">نقط الكويز + ${n(RULES.POINTS_PER_WRITTEN)} نقط على كل سؤال كتبته.</p>
    <div class="board">${rows.map((r, i) => `<div class="rk ${i === 0 && r.s.total ? 'first' : ''} ${r.m.id === member.id ? 'me' : ''}">
      <span class="pos">${n(i + 1)}</span>${avatar(r.m, 40)}
      <div class="grow"><div class="row between"><b>${esc(r.m.name)}</b><span class="pts">${n(r.s.total)}</span></div>
        <div class="bar" style="margin:6px 0 4px"><i style="width:${Math.round(r.s.total / max * 100)}%"></i></div>
        <div class="muted" style="font-size:13px">${meta('كويز ' + n(r.s.quiz), 'أسئلة ' + n(r.s.written), r.att ? (r.att.done ? 'خلّص' : 'بيحل') : room.quizOpen ? 'لسه ما بدأش' : '')}</div></div></div>`).join('')}</div></div>
    <div class="note">${room.quizOpen ? 'الترتيب بيتحدّث لما أي عضو يجاوب.' : 'الكويز لسه ما اتفتحش. دلوقتي النقط جاية من الأسئلة اللي اتكتبت.'}</div>`;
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

let draftLessons = null, draftMeta = null; // الدروس اللي لسه بتتراجع قبل التثبيت
function lessonsSheet() {
  sheet(`<h2>راجع الدروس</h2>
    <p class="muted">${draftMeta.fallback ? 'الملف مفيهوش عناوين واضحة، فقسّمناه بالصفحات. ' : 'اتطلّعت من عناوين الملف. '}غيّر الاسم أو امسح اللي مش درس.</p>
    <div style="margin:12px 0">${draftLessons.map((l, i) => `<div class="check"><input type="text" value="${esc(l.title)}" data-i="${i}" class="lt-in" style="border:0;padding:4px;flex:1;min-width:0"><button class="link" data-act="delDraft" data-arg="${i}">مسح</button></div>`).join('') || '<p class="muted">مفيش دروس.</p>'}</div>
    <div id="lerr" class="err"></div>
    <button class="btn primary" data-act="confirmLessons">ثبّت الدروس</button>`);
}

/* ---------- ٩) الأفعال (كل زر بيرن واحدة من دول) ---------- */
const ACTIONS = {
  homeTab(k) { ui.home = k; render(); },
  createRoom() {
    const name = ($('rn').value || '').trim(), mn = ($('mn').value || '').trim();
    if (!name || !mn) return ($('herr').textContent = 'اكتب اسم الغرفة واسمك.');
    const db = Store.read(); let code; do code = genCode(); while (db.rooms[code]);
    const id = uid();
    Store.createRoom({ code, name, hostId: id, created: Date.now(), members: [{ id, name: mn }], lessons: [], pdfName: '', pdfBy: null,
      claims: {}, questions: [], quizOpen: false, attempts: {} });
    Me.set(code, id); ui.tab = 'room'; render();
  },
  joinRoom() {
    const code = ($('rc').value || '').trim().toUpperCase(), mn = ($('mn').value || '').trim();
    if (!code || !mn) return ($('herr').textContent = 'اكتب الكود واسمك.');
    let id = null;
    const res = Store.mutate(code, r => {
      const same = r.members.find(m => m.name === mn);
      if (same) { id = same.id; return { ok: true }; }       // نفس الاسم = رجوع لنفس العضو
      if (r.members.length >= RULES.MAX_MEMBERS) return { ok: false, error: 'الغرفة اتملت (' + n(RULES.MAX_MEMBERS) + ' أعضاء).' };
      id = uid(); r.members.push({ id, name: mn }); return { ok: true };
    });
    if (!res.ok) return ($('herr').textContent = res.error);
    Me.set(code, id); ui.tab = 'room'; render();
  },
  copy() { navigator.clipboard && navigator.clipboard.writeText(ctx().code).then(() => toast('اتنسخ الكود')); },
  async pdf(input) {
    const f = input.files[0]; if (!f) return;
    const msg = $('pdfmsg'); msg.textContent = 'بقرا الملف…';
    try {
      const r = await extractLessons(f, (p, t) => { msg.textContent = `بقرا صفحة ${n(p)} من ${n(t)}…`; });
      draftLessons = r.lessons; draftMeta = { name: f.name, fallback: r.fallback };
      msg.textContent = ''; lessonsSheet();
    } catch (e) {
      msg.textContent = e.message === 'NO_TEXT' ? 'الملف ده صور من غير نص، فمقدرش أقراه. جرّب ملف نصه ينفع يتحدد.' : 'معرفتش أقرا الملف ده. جرّب ملف PDF تاني.';
    }
  },
  editLessons() { const c = ctx(); draftLessons = c.room.lessons.map(l => ({ ...l })); draftMeta = { name: c.room.pdfName, fallback: false, edit: true }; lessonsSheet(); },
  delDraft(i) { syncDraft(); draftLessons.splice(+i, 1); lessonsSheet(); },
  confirmLessons() {
    syncDraft();
    const ls = draftLessons.filter(l => l.title.trim());
    if (ls.length < 2) return ($('lerr').textContent = 'محتاجين درسين على الأقل.');
    const c = ctx();
    const res = Store.mutate(c.code, r => {
      if (r.quizOpen) return { ok: false, error: 'الكويز اتفتح.' };
      const keep = new Set(ls.map(l => l.id));
      r.lessons = ls; r.pdfName = draftMeta.name; r.pdfBy = draftMeta.edit ? r.pdfBy : c.id;
      // أي حجز أو سؤال لدرس اتمسح بيتشال
      Object.keys(r.claims).forEach(k => { if (!keep.has(k)) delete r.claims[k]; });
      r.questions = r.questions.filter(q => keep.has(q.lessonId));
      return { ok: true };
    });
    if (!res.ok) return ($('lerr').textContent = res.error);
    closeSheet(); render(); toast('اتثبّتت ' + n(ls.length) + ' دروس');
  },
  claim(lid) {
    const c = ctx();
    const res = Store.mutate(c.code, r => {
      if (r.quizOpen) return { ok: false, error: 'الكويز اتفتح.' };
      if (r.claims[lid] && r.claims[lid] !== c.id) return { ok: false, error: 'حد سبقك على الدرس ده.' };
      Object.keys(r.claims).forEach(k => { if (r.claims[k] === c.id) delete r.claims[k]; }); // درس واحد لكل عضو
      r.claims[lid] = c.id; return { ok: true };
    });
    if (!res.ok) toast(res.error);
    render();
  },
  saveQs() {
    const c = ctx(), form = $('qf'), lid = form.dataset.lesson, out = [];
    for (let i = 0; i < RULES.QUESTIONS_PER_LESSON; i++) {
      const q = ($('q' + i).value || '').trim();
      const opts = [0, 1, 2, 3].map(k => ($(`o${i}_${k}`).value || '').trim());
      const ans = document.querySelector(`input[name=a${i}]:checked`);
      if (!q || opts.some(o => !o) || !ans) return ($('qerr').textContent = `سؤال ${n(i + 1)} ناقص: السؤال والأربع اختيارات وعلامة الصح.`);
      out.push({ q, opts, ans: +ans.value });
    }
    const res = Store.mutate(c.code, r => {
      if (r.quizOpen) return { ok: false, error: 'الكويز اتفتح.' };
      r.questions = r.questions.filter(x => !(x.lessonId === lid && x.authorId === c.id));
      out.forEach(o => r.questions.push({ id: uid(), lessonId: lid, authorId: c.id, ...o }));
      return { ok: true };
    });
    if (!res.ok) return ($('qerr').textContent = res.error);
    toast('اتحفظت أسئلتك'); render();
  },
  openQuiz() {
    const c = ctx();
    const res = Store.mutate(c.code, r => canOpenQuiz(r) ? (r.quizOpen = true, { ok: true }) : { ok: false, error: 'محتاجين أسئلة من ٢ أعضاء على الأقل.' });
    if (!res.ok) toast(res.error); render();
  },
  startQuiz() {
    const c = ctx();
    Store.mutate(c.code, r => {
      if (r.attempts[c.id]) return;
      const pool = QuestionSources[QuestionSources.active].forMember(r, c.id);
      if (!pool.length) return;
      r.attempts[c.id] = { qids: pool.map(q => q.id), idx: 0, qStart: Date.now(), answers: {}, done: false };
    });
    ui.fb = null; render();
  },
  answer(k) {
    const c = ctx(); k = +k;
    Store.mutate(c.code, r => {
      const a = r.attempts[c.id], qid = a.qids[a.idx];
      if (a.answers[qid]) return;
      const q = r.questions.find(x => x.id === qid);
      const ms = Math.min(RULES.SECONDS_PER_Q * 1000, Date.now() - a.qStart), ok = k === q.ans;
      a.answers[qid] = { choice: k, ms, correct: ok, pts: pointsFor(ok, ms) };
    });
    ui.fb = Date.now() + RULES.FEEDBACK_MS; render();
  },
  leave() { Me.clear(); render(); }
};
function syncDraft() { document.querySelectorAll('.lt-in').forEach(el => { if (draftLessons[+el.dataset.i]) draftLessons[+el.dataset.i].title = el.value; }); }

/* ---------- ١٠) التشغيل والتزامن بين التبويبات ---------- */
// لما تبويب تاني يكتب، بنعيد الرسم. بس لو أنا بكتب في خانة دلوقتي، بنأجّل لحد ما أخلص (عشان منمسحش كلامي).
Store.onChange(() => {
  const c = ctx();
  if (c && ui.tab === 'quiz' && c.room.attempts[c.id] && !c.room.attempts[c.id].done && c.room.quizOpen) return; // وأنا بحل كويز مفيش داعي
  const a = document.activeElement;
  if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.type !== 'file') { ui.pending = true; return; }
  if ($('ov')) return; // شيت مفتوح
  render();
});
document.addEventListener('focusout', () => setTimeout(() => {
  const a = document.activeElement;
  if (ui.pending && !(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA'))) { ui.pending = false; if (!$('ov')) render(); }
}, 50));
window.addEventListener('DOMContentLoaded', () => 0);
render();
