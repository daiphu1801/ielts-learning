// Sổ học IELTS · giao diện web. Dữ liệu nằm trong Google Sheet, đọc/ghi qua /api/gs.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $('#app');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (s) => { const n = parseFloat(String(s ?? '').replace('%', '').replace(',', '.')); return isNaN(n) ? 0 : n; };
  const safeUrl = (u) => /^https?:\/\//i.test(String(u || '')) ? String(u) : '';

  let auth = null;
  try { auth = JSON.parse(localStorage.getItem('ielts-auth') || 'null'); } catch { auth = null; }
  const VIEWS = ['today', 'check', 'review', 'progress'];
  let view = VIEWS.includes(new URLSearchParams(location.search).get('view')) ? new URLSearchParams(location.search).get('view') : 'today';
  const charts = [];

  // ---------- API ----------
  async function api(action, data = {}, quiet = false) {
    const body = { action, ...data };
    if (auth) { body.p = auth.p; body.pin = auth.pin; }
    const r = await fetch('/api/gs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    let j;
    try { j = await r.json(); } catch { throw new Error('Máy chủ không phản hồi.'); }
    if (!j.ok) {
      if (/PIN/.test(j.error || '') && action !== 'login' && !quiet) logout();
      throw new Error(j.error || 'Có lỗi xảy ra.');
    }
    return j;
  }
  function toast(msg, err) {
    const t = $('#toast'); t.textContent = msg; t.className = 'toast on' + (err ? ' err' : '');
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.className = 'toast'), err ? 5000 : 3000);
  }
  // Ghi dữ liệu: cập nhật giao diện ngay (lạc quan), gửi lên sheet ở nền theo hàng đợi.
  let queue = Promise.resolve(), pending = 0, gen = 0;
  function act(btn, { check, send, patch, msg }) {
    let v;
    try { v = check ? check() : undefined; } catch (e) { toast(e.message, true); return; }
    if (v === false) return;
    if (patch) {
      const c = cache[key(patch.a)];
      if (c) { try { patch.f(c.d, v); saveCache(); } catch { /* bỏ qua */ } }
      if (patch.after) patch.after();
    }
    pending++; gen++; busyBar(1);
    const y = window.scrollY;
    if (patch) { render().then(() => window.scrollTo({ top: y })); toast('Đang lưu lên sheet…'); }
    else if (btn) { btn.disabled = true; btn.textContent = 'Đang lưu…'; }
    queue = queue.then(() => send(v)).then((r) => {
      toast(msg || (r && r.msg) || 'Đã lưu.');
      return true;
    }, (e) => { toast('Chưa lưu được: ' + e.message, true); return false; })
      .then(async (ok) => {
        pending--; busyBar(-1);
        if (pending) return;
        markStale();
        Object.keys(inflight).forEach((k) => delete inflight[k]);
        if (!ok || !patch) { forceFresh = true; try { await render(); } finally { forceFresh = false; } window.scrollTo({ top: y }); }
        else await revalidate(VIEW_ACTION[view]);
        prefetch();
      });
  }
  const skel = (n = 3) => Array.from({ length: n }, () => '<div class="skel"></div>').join('');

  // ---------- bộ nhớ đệm: hiện ngay dữ liệu đã lưu, tải bản mới ở nền ----------
  const CK = 'ielts-cache-v1', FRESH = 20000, TOO_OLD = 6 * 3600e3;
  const VIEW_ACTION = { today: 'today', check: 'checkList', review: 'reviewList', progress: 'progress' };
  const ABORT = new Error('abort');
  let cache = {};
  try { cache = JSON.parse(localStorage.getItem(CK) || '{}'); } catch { cache = {}; }
  let forceFresh = false, seq = 0, busyN = 0;
  const inflight = {};
  const key = (a) => (auth ? auth.p : 'x') + ':' + a;
  const saveCache = () => { try { localStorage.setItem(CK, JSON.stringify(cache)); } catch { /* đầy bộ nhớ */ } };
  function fetchStore(a, quiet) {
    const k = key(a);
    if (inflight[k]) return inflight[k];
    const g = gen;
    return (inflight[k] = api(a, {}, quiet).then((d) => { if (g === gen && !pending) { cache[k] = { t: Date.now(), d }; saveCache(); } return d; })
      .finally(() => delete inflight[k]));
  }
  function busyBar(n) {
    busyN = Math.max(0, busyN + n);
    let el = $('#rf');
    if (busyN && !el) { el = document.createElement('div'); el.id = 'rf'; el.className = 'refreshing'; document.body.appendChild(el); }
    if (!busyN && el) el.remove();
  }
  function userBusy() {
    const a = document.activeElement;
    if (a && app.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) return true;
    return $$('input,textarea,select', app).some((el) => (el.type === 'checkbox' ? el.checked !== el.defaultChecked : el.value !== el.defaultValue && el.value !== ''));
  }
  async function revalidate(a) {
    if (pending) return;
    const old = JSON.stringify(cache[key(a)] && cache[key(a)].d);
    busyBar(1);
    try {
      const d = await fetchStore(a);
      if (JSON.stringify(d) !== old && auth && VIEW_ACTION[view] === a && !userBusy()) render();
      updateBadges();
    } catch { /* giữ dữ liệu cũ */ } finally { busyBar(-1); }
  }
  async function load(a) {
    const c = cache[key(a)];
    if (c && !forceFresh && Date.now() - c.t < TOO_OLD) {
      if (Date.now() - c.t > FRESH) revalidate(a);
      return c.d;
    }
    busyBar(1);
    try { return await fetchStore(a); } finally { busyBar(-1); }
  }
  async function data(a) { const my = seq; const d = await load(a); if (my !== seq) throw ABORT; return d; }
  function markStale() { Object.keys(cache).forEach((k) => { if (auth && k.startsWith(auth.p + ':')) cache[k].t = Math.min(cache[k].t, Date.now() - FRESH - 1); }); saveCache(); }
  function prefetch() {
    if (!auth || pending) return;
    Object.values(VIEW_ACTION).forEach((a, i) => setTimeout(() => {
      const c = cache[key(a)];
      if (!pending && (!c || Date.now() - c.t > FRESH)) fetchStore(a).then(updateBadges).catch(() => {});
    }, 300 + i * 400));
    idle(() => loadChart().catch(() => {}));
  }
  const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
  let chartP = null;
  function loadChart() {
    if (window.Chart) return Promise.resolve(window.Chart);
    return chartP || (chartP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js';
      s.async = true; s.onload = () => res(window.Chart); s.onerror = () => { chartP = null; rej(new Error('chart')); };
      document.head.appendChild(s);
    }));
  }
  function updateBadges() {
    const c = cache[key('checkList')], r = cache[key('reviewList')];
    badges(c ? c.d.items.length : undefined, r ? r.d.items.filter((x) => x.dueStatus === 'Đến hạn').length + r.d.words.length + (r.d.wrong || []).length : undefined);
  }

  // ---------- điều hướng ----------
  function setView(v) {
    view = v;
    $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
    window.scrollTo({ top: 0 });
    render();
  }
  $$('[data-view]').forEach((b) => b.addEventListener('click', () => auth && setView(b.dataset.view)));
  function logout() { localStorage.removeItem('ielts-auth'); auth = null; cache = { 'x:people': cache['x:people'] }; saveCache(); render(); }
  const appBadge = {};
  function badges(check, review) {
    if (check !== undefined) appBadge.c = check || 0;
    if (review !== undefined) appBadge.r = review || 0;
    try { const n = (appBadge.c || 0) + (appBadge.r || 0); if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch { /* không hỗ trợ */ }
    [['b-check', check], ['bb-check', check], ['b-review', review], ['bb-review', review]].forEach(([id, n]) => {
      const el = document.getElementById(id); if (!el || n === undefined) return;
      el.textContent = n || ''; el.classList.toggle('on', !!n);
    });
  }

  async function render() {
    seq++;
    charts.splice(0).forEach((c) => c.destroy());
    if (!auth) return renderLogin();
    $('#me').innerHTML = `<span class="chip">${esc(auth.name)}</span><button class="btn ghost sm" id="logout">Đổi người</button>`;
    $('#logout').onclick = logout;
    const c = cache[key(VIEW_ACTION[view])];
    if (!forceFresh && (!c || Date.now() - c.t > TOO_OLD)) app.innerHTML = skel(4);
    try {
      if (view === 'today') await renderToday();
      else if (view === 'check') await renderCheck();
      else if (view === 'review') await renderReview();
      else await renderProgress();
    } catch (e) {
      if (e === ABORT) return;
      app.innerHTML = `<div class="card empty"><b>Không tải được dữ liệu</b>${esc(e.message)}<br><br><button class="btn" id="retry">Thử lại</button></div>`;
      $('#retry').onclick = render;
    }
  }

  // ---------- Đăng nhập ----------
  async function renderLogin() {
    $('#me').innerHTML = '';
    badges(0, 0);
    app.innerHTML = `<div class="login card"><h1>Chào bạn 👋</h1><p class="lead">Chọn tên và nhập mã PIN (đặt ở tab Cài đặt của sheet, ô B27 và C27).</p>
      <div class="who" id="who">${skel(1)}</div>
      <input class="pin" id="pin" type="password" inputmode="numeric" maxlength="8" placeholder="••••" autocomplete="off">
      <div class="row" style="margin-top:14px"><button class="btn primary" id="go" style="flex:1">Vào sổ học</button></div></div>`;
    let people = ['Đại Phú', 'Phương Anh'];
    try { people = (await load('people')).people; } catch (e) { toast(e.message, true); }
    let sel = null;
    $('#who').innerHTML = people.map((n, i) => `<button data-p="${i}">${esc(n)}</button>`).join('');
    $$('#who button').forEach((b) => b.onclick = () => { sel = +b.dataset.p; $$('#who button').forEach((x) => x.classList.toggle('sel', x === b)); $('#pin').focus(); });
    const go = async () => {
      if (sel === null) return toast('Chọn tên của bạn trước.', true);
      const pin = $('#pin').value.trim();
      if (!pin) return toast('Nhập mã PIN.', true);
      auth = { p: sel, pin, name: people[sel] };
      const pre = fetchStore('today', true).catch(() => {}); // tải song song với bước kiểm tra PIN
      try { await api('login'); await pre; localStorage.setItem('ielts-auth', JSON.stringify(auth)); $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view)); await render(); prefetch(); }
      catch (e) { auth = null; toast(e.message, true); }
    };
    $('#go').onclick = go;
    $('#pin').addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  }

  // ---------- Hôm nay ----------
  function parseTask(task) {
    const lines = String(task).replace(/vào tab Sổ lỗi/g, 'ở mục "Ghi lỗi gặp phải"').replace(/ở cột Điểm/g, 'ở ô Số câu đúng').replace(/ở cột Link nộp/g, 'vào ô Link bài nộp').split('\n').map((s) => s.trim()).filter(Boolean);
    const title = lines.shift() || '';
    const steps = [], other = [];
    let done = '';
    lines.forEach((l) => { if (/^\d+\.\s/.test(l)) steps.push(l.replace(/^\d+\.\s/, '')); else if (l.startsWith('✔')) done = l.replace(/^✔\s*/, ''); else other.push(l); });
    return { title, steps, done, other };
  }
  const stClass = (s) => 'st-' + String(s || 'Chưa làm').replace(/\s/g, '-');
  const isDone = (s) => ['Đã nộp', 'Hoàn thành', 'Cần ôn lại'].includes(s);

  async function renderToday() {
    const d = await data('today');
    const s = d.steps;
    const it = d.items;
    const doneN = it.filter((x) => isDone(x.status)).length;
    const stepDone = s.filter((x) => x.done).length;
    const firstStep = s.findIndex((x) => !x.done);
    const todo = it.filter((x) => !isDone(x.status)), done = it.filter((x) => isDone(x.status));
    const firstItem = todo.length ? todo[0].pos : null;
    const pct = it.length ? Math.round((doneN / it.length) * 100) : 0;
    const wk = (d.weekTitle.match(/đã làm [\d,.]+ \/ tối thiểu \d+ buổi/) || [''])[0];
    const remain = (d.weekSub.match(/còn khoảng \d+ phút/) || [''])[0];
    const weekLine = [wk ? 'Tuần này ' + wk : 'Tối thiểu 2 buổi/tuần', remain, 'làm vào ngày bạn rảnh'].filter(Boolean).join(' · ');
    const banners = d.banners.filter((b) => !/^✓/.test(b.trim()));
    const step = (i, title, hint, body) => acc('step-' + i, i === firstStep, 'daily',
      `<span class="num">${'①②③'[i]}</span><span class="acc-t">${title}</span>${s[i].done ? '<span class="chip g sm">✔ Xong</span>' : `<span class="hint">${hint}</span>`}`,
      body, s[i].done ? 'ok' : '');
    app.innerHTML = `
      <div class="hello"><h1>Chào ${esc(d.name)}!</h1><span class="small">${esc(d.date)}</span></div>
      <div class="chips">
        <span class="chip y">${esc(d.session)}</span>
        <span class="chip o">🔥 ${esc(d.streak)}</span>
        <span class="chip">Nghe chép ${esc(d.stage)}</span>
      </div>
      ${d.startBanner && !/^Đang học/.test(d.startBanner) ? `<div class="banner start">${esc(d.startBanner)}</div>` : ''}
      ${banners.map((b) => `<div class="banner">${esc(b)}</div>`).join('')}

      <h2>Việc mỗi ngày <span class="sub">${stepDone}/3 xong · ngày bận chỉ cần ② và ③</span></h2>
      <div class="daily">
        ${step(0, 'Ôn bài đến hạn', '5–10 phút', `<p class="muted">${esc(s[0].what)}</p><div class="row"><button class="btn sm" data-go="review">Mở Ôn lại</button></div>`)}
        ${step(1, 'Nghe chép Parroto', '~20 phút', `
          <p class="muted">${d.parroto.title ? `<b>${esc(d.parroto.title)}</b> · ${esc(d.parroto.level)}` : esc(s[1].what)}</p>
          ${safeUrl(d.parroto.url) ? `<div><a class="btn sm orange" target="_blank" rel="noopener" href="${esc(safeUrl(d.parroto.url))}">Mở bài trên Parroto ↗</a></div>` : ''}
          <div class="row">
            <label class="field">Tổng số từ<input type="number" id="tot" min="1" inputmode="numeric"></label>
            <label class="field">Số từ sai<input type="number" id="wrong" min="0" inputmode="numeric"></label>
          </div>
          <div class="field">Từ chép sai <span class="opt">(gõ từ đúng rồi Enter · không bắt buộc)</span>
            <div class="wadd"><input id="wnew" type="text" placeholder="vd: temperature" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><button type="button" class="btn sm" id="wadd">Thêm</button></div>
          </div>
          <div id="wlist" class="wlist"></div>
          <label class="check"><input type="checkbox" id="shadow"> Đã shadowing</label>
          <div class="row"><button class="btn primary" id="saveListen">Lưu nghe chép</button></div>`)}
        ${step(2, 'Học từ mới Oxford 3000', '~15 phút', `
          <p class="muted">${esc(s[2].what)}</p>
          <div><a class="btn sm orange" target="_blank" rel="noopener" href="${esc(safeUrl(d.oxfordUrl))}">Mở Oxford 3000 ↗</a></div>
          <div class="row"><label class="field">Số từ đã học<input type="number" id="words" min="1" value="${esc(d.wordsPerDay || 15)}" inputmode="numeric"></label></div>
          <div class="field">Từ khó hay quên <span class="opt">(gõ từ rồi Enter · không bắt buộc)</span>
            <div class="wadd"><input id="vnew" type="text" placeholder="vd: reluctant = miễn cưỡng" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done"><button type="button" class="btn sm" id="vadd">Thêm</button></div>
          </div>
          <div id="vlist" class="wlist"></div>
          <div class="row"><button class="btn primary" id="saveWords">Lưu từ vựng</button></div>`)}
      </div>

      <h2>④ Buổi sách <span class="sub">${esc(d.session)} · ${doneN}/${it.length} bài</span></h2>
      <div class="bar big"><i style="width:${pct}%"></i></div>
      <p class="small">${esc(weekLine)}</p>
      <div id="items">${it.length ? '' : '<div class="card empty"><b>Đã hết bài sách</b>Chúc mừng! Tiếp tục luyện đề và nghe chép mỗi ngày.</div>'}</div>`;

    $$('[data-go]').forEach((b) => b.onclick = () => setView(b.dataset.go));
    $('#saveListen').onclick = (e) => act(e.target, {
      check: () => {
        const tot = $('#tot').value, words = wrongDraft.filter((w) => w.w.trim());
        let wrong = $('#wrong').value;
        if (wrong === '' && words.length) wrong = String(words.length);
        if (!tot || wrong === '') throw new Error('Nhập tổng số từ và số từ sai.');
        if (+wrong < words.length) wrong = String(words.length);
        if (+wrong > +tot) throw new Error('Số từ sai không thể lớn hơn tổng số từ.');
        return { tot: +tot, wrong: +wrong, shadow: $('#shadow').checked, words: words.map((w) => ({ ...w })) };
      },
      send: async (v) => { try { return await api('logListening', v); } catch (e) { wrongDraft = v.words; saveDraft(); throw e; } },
      patch: { a: 'today', f: (d) => { d.steps[1].done = true; }, after: () => { wrongDraft = []; saveDraft(); } }
    });
    renderWList(d.errTypes);
    const addW = () => {
      const inp = $('#wnew'), parts = inp.value.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
      if (!parts.length) return;
      const before = wrongDraft.length;
      parts.forEach((w) => wrongDraft.push({ w, as: '', type: '' }));
      inp.value = ''; inp.focus(); saveDraft(); renderWList();
      const wr = $('#wrong'); if (wr.value === '' || +wr.value === before) wr.value = wrongDraft.length;
    };
    $('#wadd').onclick = addW;
    $('#wnew').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addW(); } });
    renderVList();
    const addV = () => {
      const inp = $('#vnew');
      const parts = inp.value.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
        const i = x.search(/[=:]/);
        return i < 0 ? { w: x, note: '', type: '' } : { w: x.slice(0, i).trim(), note: x.slice(i + 1).trim(), type: '' };
      }).filter((x) => x.w);
      if (!parts.length) return;
      vocabDraft.push(...parts); inp.value = ''; inp.focus(); saveVDraft(); renderVList();
    };
    $('#vadd').onclick = addV;
    $('#vnew').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addV(); } });
    $('#saveWords').onclick = (e) => act(e.target, {
      check: () => {
        const n = +$('#words').value || 0;
        if (n <= 0) throw new Error('Nhập số từ đã học.');
        return { n, words: vocabDraft.filter((w) => w.w.trim()).map((w) => ({ ...w })) };
      },
      send: async (v) => { try { return await api('logWords', v); } catch (e) { vocabDraft = v.words; saveVDraft(); throw e; } },
      patch: { a: 'today', after: () => { vocabDraft = []; saveVDraft(); }, f: (d, v) => { d.steps[2].done = true; d.steps[2].what = d.steps[2].what.replace(/Đã ghi hôm nay: \d+/, (m) => 'Đã ghi hôm nay: ' + (+m.match(/\d+/)[0] + v.n)); } }
    });

    const box = $('#items');
    box.insertAdjacentHTML('beforeend', todo.map((x) => itemCard(x, d, x.pos === firstItem)).join(''));
    if (done.length) box.insertAdjacentHTML('beforeend', acc('done-group', false, '', `<span class="acc-t">✔ Đã xong ${done.length} bài</span><span class="hint">bấm để xem lại</span>`,
      done.map((x) => itemCard(x, d, false)).join(''), 'donegrp'));
    $$('[data-act]', box).forEach((b) => b.onclick = () => itemAction(b, it.find((x) => x.pos === +b.dataset.pos)));
    $$('[id^="pct-"]', box).forEach((el) => {
      const pos = el.id.slice(4), ok = $('#ok-' + pos), tot = $('#tot-' + pos);
      const upd = () => { const o = num(ok.value), t = num(tot.value); el.textContent = ok.value !== '' && t ? '= ' + Math.round((o / t) * 100) + '%' : ''; el.classList.toggle('low', ok.value !== '' && t > 0 && o / t < 0.7); };
      ok.addEventListener('input', upd); tot.addEventListener('input', upd);
    });
  }

  // ---------- Từ chép sai (nháp lưu trong máy tới khi bấm Lưu) ----------
  const WTYPES = ['Chính tả', 'Nối âm', 'Âm cuối', 'Từ mới', 'Nghe nhầm từ khác', 'Khác'];
  const VTYPES = ['Quên nghĩa', 'Sai chính tả', 'Sai phát âm', 'Dùng sai ngữ cảnh', 'Khác'];
  let vocabDraft = [];
  try { vocabDraft = JSON.parse(localStorage.getItem('ielts-vdraft') || '[]'); } catch { vocabDraft = []; }
  const saveVDraft = () => { try { localStorage.setItem('ielts-vdraft', JSON.stringify(vocabDraft)); } catch { /* bỏ qua */ } };
  function renderVList() {
    const box = $('#vlist'); if (!box) return;
    box.innerHTML = vocabDraft.map((w, i) => `<div class="wrow" data-i="${i}">
        <b class="ww">${esc(w.w)}</b>
        <input data-k="note" value="${esc(w.note)}" placeholder="nghĩa…" autocomplete="off">
        <select data-k="type"><option value="">Loại</option>${VTYPES.map((t) => `<option${t === w.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <button type="button" class="x" data-del aria-label="Xoá">✕</button></div>`).join('');
    $$('.wrow', box).forEach((row) => {
      const i = +row.dataset.i;
      $$('[data-k]', row).forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { vocabDraft[i][el.dataset.k] = el.value; saveVDraft(); }));
      $('[data-del]', row).onclick = () => { vocabDraft.splice(i, 1); saveVDraft(); renderVList(); };
    });
  }
  let wrongDraft = [];
  try { wrongDraft = JSON.parse(localStorage.getItem('ielts-wdraft') || '[]'); } catch { wrongDraft = []; }
  const saveDraft = () => { try { localStorage.setItem('ielts-wdraft', JSON.stringify(wrongDraft)); } catch { /* bỏ qua */ } };
  function renderWList() {
    const box = $('#wlist'); if (!box) return;
    box.innerHTML = wrongDraft.map((w, i) => `<div class="wrow" data-i="${i}">
        <b class="ww">${esc(w.w)}</b>
        <input data-k="as" value="${esc(w.as)}" placeholder="mình chép thành…" autocomplete="off" autocapitalize="off" spellcheck="false">
        <select data-k="type"><option value="">Loại lỗi</option>${WTYPES.map((t) => `<option${t === w.type ? ' selected' : ''}>${t}</option>`).join('')}</select>
        <button type="button" class="x" data-del aria-label="Xoá">✕</button></div>`).join('');
    $$('.wrow', box).forEach((row) => {
      const i = +row.dataset.i;
      $$('[data-k]', row).forEach((el) => el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', () => { wrongDraft[i][el.dataset.k] = el.value; saveDraft(); }));
      $('[data-del]', row).onclick = () => {
        wrongDraft.splice(i, 1); saveDraft(); renderWList();
        const wr = $('#wrong'); if (wr && +wr.value === wrongDraft.length + 1) wr.value = wrongDraft.length || '';
      };
    });
  }
  function speak(text) {
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = 'en-GB'; u.rate = 0.85;
      const v = speechSynthesis.getVoices().find((x) => /en[-_]GB/i.test(x.lang)) || speechSynthesis.getVoices().find((x) => /^en/i.test(x.lang));
      if (v) u.voice = v;
      speechSynthesis.cancel(); speechSynthesis.speak(u);
    } catch { toast('Máy này chưa hỗ trợ đọc phát âm.', true); }
  }
  if (window.speechSynthesis) try { speechSynthesis.getVoices(); } catch { /* bỏ qua */ }
  const revealed = new Set();
  let cardFilter = 'all';

  // Khối thu gọn: chỉ mở việc cần làm tiếp theo, còn lại hiện 1 dòng.
  const openState = {};
  function acc(id, defOpen, group, head, body, cls = '') {
    const open = id in openState ? openState[id] : defOpen;
    return `<section class="acc ${cls} ${open ? 'open' : ''}" data-acc="${id}" data-group="${group}">
      <button type="button" class="acc-h" aria-expanded="${open}">${head}<span class="chev" aria-hidden="true"></span></button>
      <div class="acc-b">${body}</div></section>`;
  }
  app.addEventListener('click', (e) => {
    const h = e.target.closest('.acc-h'); if (!h) return;
    const sec = h.parentElement, open = !sec.classList.contains('open'), g = sec.dataset.group;
    if (open && g) $$(`.acc[data-group="${g}"].open`, app).forEach((o) => { if (o !== sec) { o.classList.remove('open'); o.firstElementChild.setAttribute('aria-expanded', 'false'); openState[o.dataset.acc] = false; } });
    sec.classList.toggle('open', open); h.setAttribute('aria-expanded', String(open)); openState[sec.dataset.acc] = open;
    if (open && sec.getBoundingClientRect().top < 70) sec.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  // Điểm: bài 40 câu nhập số câu đúng; bài thường nhập đúng/tổng, web tự đổi ra %.
  const lastTotal = (pos) => { try { return localStorage.getItem('ielts-tot-' + pos) || ''; } catch { return ''; } };
  function readScore(x) {
    const okEl = $('#ok-' + x.pos);
    if (!okEl) return null; // bài không cần điểm
    if (okEl.value === '') return undefined;
    const ok = num(okEl.value);
    if (Number(x.max) === 40) { if (ok < 0 || ok > 40) throw new Error('Số câu đúng phải từ 0 đến 40.'); return ok; }
    const tot = num($('#tot-' + x.pos).value);
    if (!tot) throw new Error('Điền tổng số câu của bài.');
    if (ok < 0 || ok > tot) throw new Error('Số câu đúng không thể lớn hơn tổng số câu.');
    try { localStorage.setItem('ielts-tot-' + x.pos, String(tot)); } catch { /* bỏ qua */ }
    return Math.round((ok / tot) * 100);
  }
  function webDone(x, text) {
    if (x.needCheck) return 'Xong khi: dán link bài làm (Google Doc hoặc bản thu) và bấm Nộp bài. Người kia chấm trong 1 ngày.';
    if (x.max === '' || x.max === null) return 'Xong khi: làm hết các bước và bấm Hoàn thành.';
    if (Number(x.max) === 40) return 'Xong khi: điền số câu đúng trên 40 và bấm Hoàn thành.';
    return 'Xong khi: điền số câu đúng / tổng số câu (web tự tính %) và bấm Hoàn thành.';
  }

  function itemCard(x, d, defOpen) {
    const t = parseTask(x.task);
    const skillTag = { Listening: 'L', Reading: 'R', Writing: 'W', Speaking: 'S' }[x.skill] || '';
    const done = isDone(x.status);
    const scoreIs40 = Number(x.max) === 40;
    let side = x.doneDate && done ? `<div class="small">${esc(x.status)} ngày ${esc(x.doneDate)}</div>` : '';
    if (done) {
      if (x.needCheck) side += x.check ? `<div class="small">Check: <b>${esc(x.check)}</b>${x.score !== '' ? ` · ${esc(x.score)}/8` : ''}${x.comment ? `<br>“${esc(x.comment)}”` : ''}</div>` : '<div class="small">Đang chờ người kia check.</div>';
      else if (x.score !== '') side += `<div class="small">Điểm: <b>${esc(x.score)}${scoreIs40 ? '/40' : '%'}</b></div>`;
      if (safeUrl(x.link)) side += `<a class="btn sm" target="_blank" rel="noopener" href="${esc(safeUrl(x.link))}">Xem bài làm ↗</a>`;
      side += `<button class="btn ghost sm" data-act="reset" data-pos="${x.pos}">Đổi lại thành Chưa làm</button>`;
    } else if (x.needCheck) {
      const isW = x.skill === 'Writing';
      side += `<div class="row"><a class="btn sm orange" target="_blank" rel="noopener" href="${isW ? 'https://docs.new' : 'https://drive.google.com/drive/my-drive'}">${isW ? 'Tạo Google Doc mới ↗' : 'Mở Drive để tải bản thu ↗'}</a></div>
        <p class="tip">${isW ? 'Viết bài trong Doc → <b>Chia sẻ</b> → <b>Bất kỳ ai có đường liên kết</b> → Sao chép liên kết → dán vào ô dưới.' : 'Ghi âm bằng điện thoại → tải lên Drive → <b>Chia sẻ</b> → <b>Bất kỳ ai có đường liên kết</b> → dán link vào ô dưới.'}</p>
        <label class="field">Link bài nộp<input type="url" id="link-${x.pos}" value="${esc(x.link)}" placeholder="https://docs.google.com/…"></label>
        <button class="btn primary" data-act="submit" data-pos="${x.pos}">Nộp bài</button>`;
    } else {
      const noScore = x.max === '' || x.max === null;
      if (!noScore && scoreIs40) side += `<label class="field">Số câu đúng<span class="frac"><input type="number" id="ok-${x.pos}" min="0" max="40" inputmode="numeric"><b>/ 40</b></span></label>`;
      else if (!noScore) side += `<div class="field">Số câu đúng<span class="frac"><input type="number" id="ok-${x.pos}" min="0" inputmode="numeric" aria-label="Số câu đúng"><b>/</b><input type="number" id="tot-${x.pos}" min="1" inputmode="numeric" value="${esc(lastTotal(x.pos))}" aria-label="Tổng số câu"><b>câu</b><span class="pct" id="pct-${x.pos}"></span></span></div>`;
      side += `<label class="field">Link bài làm <span class="opt">(không bắt buộc)</span><input type="url" id="link-${x.pos}" value="${esc(x.link)}" placeholder="Google Doc, ảnh chụp bài làm…"></label>
        <div class="row"><button class="btn olive" data-act="done" data-pos="${x.pos}">Hoàn thành</button>
        ${noScore ? '' : `<button class="btn sm" data-act="review" data-pos="${x.pos}">Cần ôn lại</button>`}</div>`;
    }
    side += `<details><summary>Ghi lỗi gặp phải</summary><div class="row" style="margin-top:8px">
        <select id="err-${x.pos}"><option value="">Loại lỗi…</option>${d.errTypes.map((e) => `<option>${esc(e)}</option>`).join('')}</select>
        <input type="text" id="errt-${x.pos}" placeholder="Nội dung (không bắt buộc)" style="flex:1">
        <button class="btn sm" data-act="err" data-pos="${x.pos}">Lưu lỗi</button></div></details>`;
    const links = [safeUrl(x.url) ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(safeUrl(x.url))}">${x.pages ? 'Sách ' + esc(x.pages) : 'Tài liệu'} ↗</a>` : '',
      safeUrl(x.audio) ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(safeUrl(x.audio))}">Audio ↗</a>` : ''].join('');
    const head = `${skillTag ? `<span class="tag ${skillTag}">${skillTag}</span>` : ''}<span class="acc-t">${esc(t.title)}</span>
      <span class="hint">⏱ ${esc(x.mins)}′</span><span class="status ${stClass(x.status)}">${esc(x.status)}</span>`;
    return acc('item-' + x.pos, defOpen, 'items', head, `<div class="item"><div>
        <div class="meta"><span class="tag">${esc(x.flow)}</span>${skillTag ? `<span class="tag ${skillTag}">${esc(x.skill)}</span>` : ''}</div>
        ${t.steps.length ? `<ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
        ${t.other.map((o) => `<p class="small">${esc(o)}</p>`).join('')}
        ${t.done ? `<div class="donewhen">✔ ${esc(webDone(x, t.done))}</div>` : ''}
        ${links ? `<div class="row" style="margin-top:10px">${links}</div>` : ''}
      </div><div class="side">${side}</div></div>`);
  }

  function itemAction(btn, x) {
    const a = btn.dataset.act, pos = x.pos;
    const today = new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const setItem = (fields) => ({ a: 'today', f: (d) => { const it = d.items.find((i) => i.pos === pos); if (it) Object.assign(it, fields); } });
    const setF = (field, value, extra) => api('setField', { pos, field, value, ...(extra || {}) });
    const next = () => Object.keys(openState).forEach((k) => { if (k.startsWith('item-') || k === 'done-group') delete openState[k]; });
    if (a === 'reset') return act(btn, {
      check: () => confirm('Đổi bài này về Chưa làm?'),
      send: () => setF('tt', 'Chưa làm'), msg: 'Đã đổi về Chưa làm.',
      patch: { ...setItem({ status: 'Chưa làm', doneDate: '', check: '', comment: '' }), after: next }
    });
    if (a === 'submit') return act(btn, {
      check: () => {
        const link = $('#link-' + pos).value.trim();
        if (!/^https?:\/\//i.test(link)) throw new Error('Dán link bài nộp (bắt đầu bằng https://).');
        return link;
      },
      send: async (link) => { await setF('link', link); return setF('tt', 'Đã nộp'); },
      msg: 'Đã nộp bài. Người kia sẽ check trong 1 ngày.',
      patch: { a: 'today', after: next, f: (d, link) => { const it = d.items.find((i) => i.pos === pos); if (it) Object.assign(it, { status: 'Đã nộp', link, doneDate: today, check: '', comment: '' }); } }
    });
    if (a === 'done' || a === 'review') {
      const st = a === 'done' ? 'Hoàn thành' : 'Cần ôn lại';
      return act(btn, {
        check: () => {
          const sc = readScore(x);
          if (sc === undefined && a === 'done') throw new Error('Điền số câu đúng trước khi bấm Hoàn thành.');
          const linkEl = $('#link-' + pos), link = linkEl ? linkEl.value.trim() : '';
          if (link && !/^https?:\/\//i.test(link)) throw new Error('Link bài làm phải bắt đầu bằng https://');
          return { sc: sc === undefined ? null : sc, link: link !== (x.link || '') ? link : null };
        },
        send: async ({ sc, link }) => { if (link !== null) await setF('link', link); if (sc !== null) await setF('sc', sc); return setF('tt', st); },
        msg: a === 'done' ? 'Đã hoàn thành bài.' : 'Đã đánh dấu cần ôn lại (ôn sau 3 ngày).',
        patch: { a: 'today', after: next, f: (d, v) => { const it = d.items.find((i) => i.pos === pos); if (it) Object.assign(it, { status: st, doneDate: today }, v.sc !== null ? { score: v.sc } : {}, v.link !== null ? { link: v.link } : {}); } }
      });
    }
    if (a === 'err') return act(btn, {
      check: () => {
        const type = $('#err-' + pos).value, text = $('#errt-' + pos).value.trim();
        if (!type && !text) throw new Error('Chọn loại lỗi hoặc ghi nội dung.');
        return { type, text };
      },
      send: ({ type, text }) => (type ? setF('err', type, { text }) : setF('note', text)),
      msg: 'Đã ghi vào Sổ lỗi.'
    });
  }

  // ---------- Check chéo ----------
  async function renderCheck() {
    const d = await data('checkList');
    badges(d.items.length, undefined);
    const rubric = `<table><tr><th>Điểm</th><th>Viết: ý · liên kết · từ vựng · ngữ pháp</th><th>Nói: lưu loát · từ vựng · ngữ pháp · phát âm</th></tr>
      <tr><td class="n">0</td><td>Chưa đạt, lạc đề hoặc khó hiểu</td><td>Khó hiểu</td></tr>
      <tr><td class="n">1</td><td>Có ý nhưng sai nhiều hoặc thiếu</td><td>Hiểu được nhưng ngập ngừng, sai nhiều</td></tr>
      <tr><td class="n">2</td><td>Rõ ý, sai ít (mức 5.0–5.5)</td><td>Trôi chảy vừa phải, sai ít</td></tr></table>`;
    app.innerHTML = `<h1>Check chéo</h1><p class="lead">${d.items.length ? `${d.items.length} bài của <b>${esc(d.owner)}</b> chờ bạn chấm, nên chấm trong 1 ngày.` : `Bài Viết, Nói của <b>${esc(d.owner)}</b> sẽ hiện ở đây khi được nộp.`}</p>
      ${acc('rubric', false, '', '<span class="acc-t">📏 Thang chấm: 4 tiêu chí × 0–2 điểm (tối đa 8)</span>', rubric, 'flat')}
      <div id="cc">${d.items.length ? '' : '<div class="card empty"><b>Không có bài nào chờ check</b>Bạn đã chấm hết rồi.</div>'}</div>`;
    const box = $('#cc');
    box.innerHTML += d.items.map((x, i) => {
      const t = parseTask(x.task), tag = x.skill === 'Writing' ? 'W' : 'S';
      const head = `<span class="tag ${tag}">${tag}</span><span class="acc-t">${esc(t.title)}</span><span class="hint">${x.waitDays !== '' && +x.waitDays >= 1 ? `chờ ${esc(x.waitDays)} ngày` : 'nộp ' + esc(x.doneDate)}</span>`;
      return acc('cc-' + x.pos, i === 0, 'check', head, `<div class="item"><div>
        ${t.steps.length ? `<ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
        ${safeUrl(x.link) ? `<a class="btn orange" target="_blank" rel="noopener" href="${esc(safeUrl(x.link))}">Mở bài nộp ↗</a>` : '<p class="small">Chưa có link bài nộp.</p>'}
      </div><div class="side">
        <label class="field">Điểm rubric (0–8)<select id="cs-${x.pos}"><option value="">Chọn…</option>${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n) => `<option>${n}</option>`).join('')}</select></label>
        <label class="field">Nhận xét<textarea id="cm-${x.pos}" placeholder="1 lỗi chính và 1 gợi ý"></textarea></label>
        <div class="row"><button class="btn olive" data-v="Đạt" data-pos="${x.pos}">Đạt</button><button class="btn red" data-v="Trả về" data-pos="${x.pos}">Trả về</button></div>
      </div></div>`);
    }).join('');
    $$('[data-v]', box).forEach((b) => b.onclick = () => act(b, {
      check: () => ({ pos: +b.dataset.pos, verdict: b.dataset.v, score: $('#cs-' + b.dataset.pos).value, comment: $('#cm-' + b.dataset.pos).value.trim() }),
      send: (v) => api('submitCheck', v),
      patch: { a: 'checkList', f: (d, v) => { d.items = d.items.filter((x) => x.pos !== v.pos); } }
    }));
  }

  // ---------- Ôn lại ----------
  async function renderReview() {
    const d = await data('reviewList');
    const dueItems = d.items.filter((x) => x.dueStatus === 'Đến hạn'), later = d.items.filter((x) => x.dueStatus !== 'Đến hạn');
    const wrong = d.wrong || [];
    const nL = wrong.filter((w) => w.src !== 'vocab').length, nV = wrong.length - nL;
    if (!(nL && nV)) cardFilter = 'all';
    const shown = wrong.filter((w) => cardFilter === 'all' || (cardFilter === 'vocab' ? w.src === 'vocab' : w.src !== 'vocab'));
    const wordCard = (w) => {
      const v = w.src === 'vocab', open = revealed.has(w.row);
      const ans = v
        ? `<button type="button" class="wans vocab ${open ? '' : 'hid'}" data-reveal="${w.row}"><span class="wword">${esc(w.w)}</span><b>${esc(w.note || 'Chưa ghi nghĩa – tự nhớ nghĩa rồi chọn')}</b><i>Chạm để xem nghĩa</i></button>`
        : `<button type="button" class="wans ${open ? '' : 'hid'}" data-reveal="${w.row}"><b>${esc(w.w)}</b>${w.as ? `<s>${esc(w.as)}</s>` : ''}<i>Chạm để xem đáp án</i></button>`;
      return `<div class="card wcard ${v ? 'v' : ''}">
          <div class="wtop"><button type="button" class="spk" data-spk="${esc(w.w)}" aria-label="Nghe phát âm">🔊</button>${ans}</div>
          <div class="small"><span class="tag">${v ? '📘 Từ vựng' : '🎧 Nghe chép'}</span> ${w.type ? `<span class="tag">${esc(w.type)}</span> ` : ''}${v ? '' : esc(w.lesson) + ' · '}${esc(w.date)} · đã ôn ${w.rev}/4</div>
          ${!v && w.note ? `<div class="small">📝 ${esc(w.note)}</div>` : ''}
          <div class="row"><button class="btn olive sm" data-mw="${w.row}" data-ok="1">Nhớ rồi</button><button class="btn red sm" data-mw="${w.row}" data-ok="0">Vẫn sai</button></div></div>`;
    };
    const dueN = dueItems.length + d.words.length + wrong.length;
    badges(undefined, dueN);
    const card = (x, open) => {
      const t = parseTask(x.task), due = x.dueStatus === 'Đến hạn';
      const head = `<span class="tag">${esc(x.skill[0] || '')}</span><span class="acc-t">${esc(t.title)}</span><span class="hint">${due ? 'đến hạn' : 'hạn ' + esc(x.due)}</span>`;
      return acc('rv-' + x.pos, open, 'review', head, `<div class="item"><div>
        <div class="meta"><span class="tag">${esc(x.reason)}</span>${x.pct ? `<span class="tag">${esc(x.pct)}</span>` : ''}</div>
        ${t.steps.length ? `<ol class="steps">${t.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
        ${safeUrl(x.url) ? `<a class="btn sm" target="_blank" rel="noopener" href="${esc(safeUrl(x.url))}">${x.pages ? 'Sách ' + esc(x.pages) : 'Tài liệu'} ↗</a>` : ''}
      </div><div class="side"><div class="small">Hạn ôn: ${esc(x.due)} · đã ôn ${x.rev}/2 lần</div>
        <button class="btn ${due ? 'olive' : ''}" data-rv="${x.pos}">Đã ôn lần ${x.rev + 1}</button></div></div>`);
    };
    app.innerHTML = `<h1>Ôn lại</h1><p class="lead">${dueN ? `Hôm nay có <b>${dueN}</b> mục cần ôn.` : 'Hôm nay không có gì đến hạn ôn. 🎉'}</p>
      ${wrong.length ? `<h2>Thẻ từ đến hạn <span class="sub">${wrong.length} từ</span></h2>
        ${nL && nV ? `<div class="chips filt">${[['all', 'Tất cả ' + wrong.length], ['listen', '🎧 Nghe chép ' + nL], ['vocab', '📘 Từ vựng ' + nV]].map(([k, t]) => `<button type="button" class="chip ${cardFilter === k ? 'y' : ''}" data-filt="${k}">${t}</button>`).join('')}</div>` : ''}
        <p class="small">🎧 Nghe chép: bấm 🔊, tự đánh vần trong đầu rồi chạm thẻ xem từ đúng. 📘 Từ vựng: nhìn từ, tự nhớ nghĩa rồi chạm thẻ xem nghĩa.</p>
        <div class="wgrid">${shown.map(wordCard).join('')}</div>` : ''}
      ${d.words.length ? `<h2>Lô từ đến hạn</h2><div class="card list">${d.words.map((w) => `<div class="li"><div><b>${esc(w.n)} từ</b> <span class="small">· học ngày ${esc(w.date)} · đã ôn ${w.reviewed}/4</span></div><button class="btn olive sm" data-wd="${w.row}">Đã ôn</button></div>`).join('')}</div>` : ''}
      ${dueItems.length ? `<h2>Bài đến hạn</h2>${dueItems.map((x, i) => card(x, i === 0)).join('')}` : ''}
      ${later.length ? acc('rv-later', false, '', `<span class="acc-t">🗓 Sắp tới: ${later.length} bài</span><span class="hint">chưa đến hạn</span>`, later.map((x) => card(x, false)).join(''), 'donegrp') : ''}
      <p class="small" style="margin-top:14px">Bài dưới 70%, bị trả về hoặc tự chọn Cần ôn lại: ôn sau 3 ngày rồi 7 ngày. Lô từ: sau 1, 3, 7, 14 ngày.</p>`;
    $$('[data-spk]').forEach((b) => b.onclick = () => speak(b.dataset.spk));
    $$('[data-reveal]').forEach((b) => b.onclick = () => { revealed.add(+b.dataset.reveal); b.classList.remove('hid'); if (!b.classList.contains('vocab')) speak(b.querySelector('b').textContent); });
    $$('[data-filt]').forEach((b) => b.onclick = () => { cardFilter = b.dataset.filt; render(); });
    $$('[data-mw]').forEach((b) => b.onclick = () => act(b, {
      check: () => ({ row: +b.dataset.mw, ok: b.dataset.ok === '1' }),
      send: (v) => api('markWrong', v),
      patch: { a: 'reviewList', f: (d, v) => { d.wrong = (d.wrong || []).filter((w) => w.row !== v.row); } }
    }));
    $$('[data-rv]').forEach((b) => b.onclick = () => act(b, {
      check: () => +b.dataset.rv, send: (pos) => api('markReviewed', { pos }),
      patch: { a: 'reviewList', f: (d, pos) => { d.items = d.items.filter((x) => x.pos !== pos); } }
    }));
    $$('[data-wd]').forEach((b) => b.onclick = () => act(b, {
      check: () => +b.dataset.wd, send: (row) => api('markWords', { row }),
      patch: { a: 'reviewList', f: (d, row) => { d.words = d.words.filter((w) => w.row !== row); } }
    }));
  }

  // ---------- Tiến độ ----------
  async function renderProgress() {
    const my = seq;
    const d = await data('progress');
    const [A, B] = d.people;
    const colA = '#2F6FB3', colB = '#ED7A13';
    app.innerHTML = `<h1>Tiến độ</h1><p class="lead">So sánh ${esc(A)} và ${esc(B)}. Số liệu tự tính từ Google Sheet.</p>
      <div class="grid g2">
        <div class="card"><h2 style="margin-top:0">Chỉ số</h2><table><tr><th></th><th>${esc(A)}</th><th>${esc(B)}</th></tr>
          ${d.metrics.map((m) => `<tr><td>${esc(m.name)}</td><td class="n">${esc(m.v[0])}</td><td class="n">${esc(m.v[1])}</td></tr>`).join('')}
          <tr><td>Số buổi sách đã xong</td><td class="n">${esc(d.gap.sessions[0])}</td><td class="n">${esc(d.gap.sessions[1])}</td></tr></table>
          <p class="small">Chênh lệch: <b>${esc(d.gap.diff)} buổi</b> · ${esc(d.gap.msg)}</p></div>
        <div class="card"><h2 style="margin-top:0">Tiến độ theo nhóm bài</h2>
          ${d.groups.map((g) => `<div style="margin:10px 0"><div class="row" style="justify-content:space-between"><b style="font-size:14px">${esc(g.name)}</b><span class="small">${esc(g.done[0])} · ${esc(g.done[1])} / ${esc(g.total)}</span></div>
            <div class="bar"><i style="width:${Math.min(100, num(g.pct[0]))}%;background:${colA}"></i></div><div class="bar"><i style="width:${Math.min(100, num(g.pct[1]))}%;background:${colB}"></i></div></div>`).join('')}
          <p class="small"><b style="color:${colA}">■</b> ${esc(A)} &nbsp; <b style="color:${colB}">■</b> ${esc(B)}</p></div>
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><h2 style="margin-top:0">Số buổi sách mỗi tuần</h2><div class="chartbox"><canvas id="c1"></canvas></div></div>
        <div class="card"><h2 style="margin-top:0">Độ chính xác nghe chép</h2><div class="chartbox"><canvas id="c2"></canvas></div></div>
      </div>
      ${d.wrongStats ? `<div class="card" style="margin-top:16px"><h2 style="margin-top:0">Sổ từ ôn: từ hay sai, hay quên</h2><div class="grid g2">
        ${d.wrongStats.map((w, i) => `<div><b style="color:${i ? colB : colA}">${esc(d.people[i])}</b>
          <p class="small">${w.total} từ trong sổ · đã thuộc ${w.learned}</p>
          ${(w.listen ? [['🎧 Nghe chép', w.listen], ['📘 Từ vựng', w.vocab]] : [['', w]]).map(([lb, st]) => `<div class="statblk">${lb ? `<b class="small">${lb} · ${st.total} từ · thuộc ${st.learned}</b>` : ''}
            ${st.top.length ? `<div class="chips">${st.top.map(([k, n]) => `<span class="chip">${esc(k)}${n > 1 ? ` ×${n}` : ''}</span>`).join('')}</div>` : '<p class="small">Chưa có từ nào.</p>'}
            ${st.types.length ? `<p class="small">Hay gặp nhất: ${st.types.slice(0, 3).map(([k, n]) => `<b>${esc(k)}</b> (${n})`).join(' · ')}</p>` : ''}</div>`).join('')}</div>`).join('')}
        </div></div>` : ''}
      <div class="card" style="margin-top:16px"><h2 style="margin-top:0">Top 3 loại lỗi trong 7 ngày</h2><table><tr><th>Hạng</th><th>${esc(A)}</th><th>${esc(B)}</th></tr>
        ${d.top.map((t) => `<tr><td class="n">${esc(t.rank)}</td><td>${esc(t.dp[0])} (${esc(t.dp[1])})</td><td>${esc(t.pa[0])} (${esc(t.pa[1])})</td></tr>`).join('')}</table></div>`;
    try { await loadChart(); } catch { $$('.chartbox').forEach((b) => b.innerHTML = '<p class="small">Không tải được thư viện biểu đồ.</p>'); return; }
    if (my !== seq) return;
    Chart.defaults.font.family = '"Be Vietnam Pro", sans-serif';
    const labels = d.weeks.map((w) => w.label);
    charts.push(new Chart($('#c1'), { data: { labels, datasets: [
      { type: 'bar', label: A, data: d.weeks.map((w) => w.s[0]), backgroundColor: colA, borderRadius: 6 },
      { type: 'bar', label: B, data: d.weeks.map((w) => w.s[1]), backgroundColor: colB, borderRadius: 6 },
      { type: 'line', label: 'Mục tiêu', data: d.weeks.map((w) => w.goal), borderColor: '#141414', borderDash: [6, 4], pointRadius: 0 }] },
      options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true, title: { display: true, text: 'Buổi' } } } } }));
    charts.push(new Chart($('#c2'), { type: 'line', data: { labels, datasets: [
      { label: A, data: d.weeks.map((w) => w.acc[0] === null ? null : Math.round(w.acc[0] * 100)), borderColor: colA, backgroundColor: colA, spanGaps: false },
      { label: B, data: d.weeks.map((w) => w.acc[1] === null ? null : Math.round(w.acc[1] * 100)), borderColor: colB, backgroundColor: colB, spanGaps: false }] },
      options: { maintainAspectRatio: false, scales: { y: { min: 0, max: 100, title: { display: true, text: '% chép đúng' } } } } }));
  }

  $$('[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  render().then(() => { updateBadges(); prefetch(); });

  // ---------- PWA: cài như app ----------
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (standalone) document.documentElement.classList.add('standalone');
  let installEvt = null;
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  function showInstall() {
    if (standalone || $('#install')) return;
    try { if (localStorage.getItem('ielts-install-hide') > Date.now()) return; } catch { /* bỏ qua */ }
    const b = document.createElement('div'); b.id = 'install'; b.className = 'install';
    b.innerHTML = `<img src="/icons/icon-192.png" alt="" width="40" height="40"><div><b>Cài Sổ IELTS như app</b><small>Mở nhanh từ màn hình chính, toàn màn hình</small></div>
      <button class="btn primary sm" id="inst-go">Cài</button><button class="x" id="inst-x" aria-label="Đóng">✕</button>`;
    document.body.appendChild(b); document.body.classList.add('has-install');
    $('#inst-x').onclick = () => { b.remove(); document.body.classList.remove('has-install'); try { localStorage.setItem('ielts-install-hide', Date.now() + 7 * 864e5); } catch { /* bỏ qua */ } };
    $('#inst-go').onclick = async () => {
      if (installEvt) { installEvt.prompt(); const r = await installEvt.userChoice; installEvt = null; if (r.outcome === 'accepted') b.remove(); return; }
      iosSheet();
    };
  }
  function iosSheet() {
    const m = document.createElement('div'); m.className = 'sheet-bg';
    m.innerHTML = `<div class="sheet card"><h2 style="margin-top:0">Thêm vào màn hình chính</h2>
      <ol class="steps"><li>Mở trang này bằng <b>Safari</b>.</li><li>Bấm nút <b>Chia sẻ</b> <span class="ios-share">⬆︎</span> ở thanh dưới.</li><li>Kéo xuống, chọn <b>Thêm vào MH chính</b> → <b>Thêm</b>.</li></ol>
      <button class="btn primary" style="width:100%">Đã hiểu</button></div>`;
    m.onclick = (e) => { if (e.target === m || e.target.tagName === 'BUTTON') { m.remove(); const x = $('#inst-x'); if (x) x.click(); } };
    document.body.appendChild(m);
  }
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; showInstall(); });
  window.addEventListener('appinstalled', () => { const b = $('#install'); if (b) b.remove(); toast('Đã cài app. Mở từ màn hình chính nhé!'); });
  if (isIOS && !standalone) setTimeout(showInstall, 2500);
  // Mất mạng / có mạng lại
  const net = () => { document.documentElement.classList.toggle('offline', !navigator.onLine); if (navigator.onLine && auth) revalidate(VIEW_ACTION[view]); };
  window.addEventListener('online', net); window.addEventListener('offline', net); net();
  // Mở lại app sau khi để nền: tải dữ liệu mới
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && auth) { revalidate(VIEW_ACTION[view]); prefetch(); } });
  if ('serviceWorker' in navigator && location.hostname !== 'localhost') window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
})();
