/* 약속별 무료판: 모든 기록은 이 기기(localStorage)에만 저장한다. 서버로 보내지 않는다. */
(function () {
  'use strict';

  var KEY = 'yaksokbyeol.v1';
  var DOW = ['일', '월', '화', '수', '목', '금', '토'];
  var STATUS = {
    kept: { label: '지켜졌어요', tag: 'ok', short: '지켜짐', mark: '✓' },
    late: { label: '늦었어요', tag: 'warn', short: '늦음', mark: '△' },
    missed: { label: '안 됐어요', tag: 'bad', short: '안 됨', mark: '✕' }
  };

  // ---------- 저장 ----------
  function blank() {
    return { v: 1, setup: null, visits: {}, payments: {}, kid: {}, health: null };
  }
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return blank();
      var d = JSON.parse(raw);
      var b = blank();
      for (var k in b) if (d[k] === undefined) d[k] = b[k];
      // 예전 형식(달마다 하나)을 목록으로 바꾼다
      Object.keys(d.payments).forEach(function (k) { if (!Array.isArray(d.payments[k])) d.payments[k] = [d.payments[k]]; });
      return d;
    } catch (e) {
      return blank();
    }
  }
  var db = load();
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(db));
    } catch (e) {
      toast('저장 공간이 부족해 기록하지 못했어요');
    }
  }

  // ---------- 날짜 ----------
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parse(s) { var p = s.split('-'); return new Date(+p[0], +p[1] - 1, +p[2], 12); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  function dayDiff(a, b) { return Math.round((parse(iso(b)) - parse(iso(a))) / 86400000); }
  function today() { return parse(iso(new Date())); }
  function ym(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
  function ymParse(s) { var p = s.split('-'); return { y: +p[0], m: +p[1] }; }
  function lastDay(y, m) { return new Date(y, m, 0).getDate(); }
  function fmtMD(d) { return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; }
  function fmtMDW(d) { return fmtMD(d) + ' ' + DOW[d.getDay()] + '요일'; }
  function won(n) { return (Math.round(n) || 0).toLocaleString('ko-KR') + '원'; }
  function josa(w, a, b) {
    var c = w.charCodeAt(w.length - 1);
    if (c < 0xAC00 || c > 0xD7A3) return w + b;
    return w + ((c - 0xAC00) % 28 ? a : b);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- 약속 계산 ----------
  // 면접교섭: firstVisit부터 cycle일마다 시작, lengthDays일 뒤 종료(0이면 당일)
  // 함께 쓰기에서 수락된 변경 제안(overrides)이 있으면 그 회차만 옮기거나 취소한다.
  // 회차 객체: { key: 원래 시작일, start: Date, startTime, endTime, len, moved }
  function overrides() { return (db.family && db.family.overrides) || {}; }
  function allVisits(from, to) {
    var s = db.setup, out = [];
    if (!s || !s.firstVisit) return out;
    var first = parse(s.firstVisit), ov = overrides();
    var a = addDays(from, -40), b = addDays(to, 40);
    var k = Math.max(0, Math.ceil(dayDiff(first, a) / s.cycle));
    for (var d = addDays(first, k * s.cycle); dayDiff(d, b) >= 0; d = addDays(d, s.cycle)) {
      var key = iso(d), o = ov[key];
      if (o && o.cancel) continue;
      var v = { key: key, start: d, startTime: s.startTime, endTime: s.endTime, len: s.lengthDays, moved: false };
      if (o) { v.start = parse(o.date); v.startTime = o.startTime; v.endTime = o.endTime; v.moved = true; }
      if (dayDiff(v.start, to) >= 0 && dayDiff(from, addDays(v.start, v.len)) >= 0) out.push(v);
    }
    out.sort(function (x, y) { return x.start - y.start; });
    return out;
  }
  function visitAt(date) {
    var l = allVisits(date, date);
    return l.length ? l[0] : null;
  }
  function visitsStartingIn(from, to) {
    return allVisits(from, to).filter(function (v) { return dayDiff(from, v.start) >= 0 && dayDiff(v.start, to) >= 0; });
  }
  function nextVisit(after) {
    var l = visitsStartingIn(addDays(after, 1), addDays(after, 70));
    return l.length ? l[0] : null;
  }
  function prevVisit(before) {
    var l = visitsStartingIn(addDays(before, -70), addDays(before, -1));
    return l.length ? l[l.length - 1] : null;
  }
  function visitText(v) {
    var end = addDays(v.start, v.len);
    var a = fmtMD(v.start) + '(' + DOW[v.start.getDay()] + ') ' + v.startTime;
    if (v.len === 0) return a + ' ~ ' + v.endTime;
    return a + ' ~ ' + fmtMD(end) + '(' + DOW[end.getDay()] + ') ' + v.endTime;
  }
  function ruleText() {
    var s = db.setup;
    var first = parse(s.firstVisit);
    var end = addDays(first, s.lengthDays);
    var c = s.cycle === 7 ? '매주' : s.cycle === 14 ? '격주' : s.cycle + '일마다';
    if (s.lengthDays === 0) return c + ' ' + DOW[first.getDay()] + ' ' + s.startTime + ' ~ ' + s.endTime;
    return c + ' ' + DOW[first.getDay()] + ' ' + s.startTime + ' ~ ' + DOW[end.getDay()] + ' ' + s.endTime;
  }

  // 양육비: supportStart 달부터 매달 supportDay에 supportAmount
  function payDay(y, m) { return Math.min(db.setup.supportDay, lastDay(y, m)); }
  function dueDate(key) { var p = ymParse(key); return new Date(p.y, p.m - 1, payDay(p.y, p.m), 12); }
  function hasSupport() { return db.setup && db.setup.supportAmount > 0; }
  function monthsOwed(upTo) {
    // supportStart ~ upTo(포함) 중 납부일이 지난 달
    var out = [];
    if (!hasSupport()) return out;
    var st = ymParse(db.setup.supportStart);
    var y = st.y, m = st.m;
    for (var guard = 0; guard < 600; guard++) {
      var key = y + '-' + pad(m);
      if (dayDiff(dueDate(key), upTo) < 0) break;
      out.push(key);
      m++; if (m > 12) { m = 1; y++; }
    }
    return out;
  }
  function pays(key) { var p = db.payments[key]; return !p ? [] : Array.isArray(p) ? p : [p]; }
  function paidFor(key) { return pays(key).reduce(function (a, e) { return a + (e.amount || 0); }, 0); }
  function arrears(upTo) {
    var total = 0, list = [];
    monthsOwed(upTo || today()).forEach(function (k) {
      var gap = db.setup.supportAmount - paidFor(k);
      if (gap > 0) { total += gap; list.push(k); }
    });
    return { total: total, months: list };
  }
  function monthLabel(key) { var p = ymParse(key); return p.m + '월분'; }

  function monthVisitStats(y, m) {
    var from = new Date(y, m - 1, 1, 12), to = new Date(y, m - 1, lastDay(y, m), 12);
    var t = today();
    if (dayDiff(to, t) < 0) to = t;
    var due = dayDiff(from, to) >= 0 ? visitsStartingIn(from, to) : [];
    var kept = 0, unrec = 0;
    due.forEach(function (d) {
      var r = db.visits[d.key];
      if (!r) unrec++;
      else if (r.s === 'kept' || r.s === 'late') kept++;
    });
    return { due: due.length, kept: kept, unrec: unrec };
  }

  // ---------- 화면 공통 ----------
  var view = document.getElementById('view');
  var tabs = document.getElementById('tabs');
  var toastEl = document.getElementById('toast');
  var toastTimer;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }
  var LOCK = '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  function localNote() { return '<p class="small lock">' + LOCK + '기록은 이 휴대폰에만 저장돼요</p>'; }

  function sheet(html, onMount) {
    var bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = '<div class="sheet" role="dialog" aria-modal="true">' + html + '</div>';
    document.body.appendChild(bg);
    var prev = document.activeElement;
    function close() { bg.remove(); if (prev && prev.focus) prev.focus(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('[data-close]')) close(); });
    var first = bg.querySelector('input,select,textarea,button');
    if (first) first.focus();
    if (onMount) onMount(bg.querySelector('.sheet'), close);
    return close;
  }

  // ---------- 오늘 ----------
  function visitCard(v, title) {
    var key = v.key, start = v.start;
    var r = db.visits[key];
    var s = db.setup;
    var canRecord = dayDiff(start, today()) >= 0;
    var btns = Object.keys(STATUS).map(function (k) {
      var on = r && r.s === k;
      var cls = 'btn' + (on ? ' sel' + (k === 'late' ? ' warn' : k === 'missed' ? ' bad' : '') : '');
      return '<button class="' + cls + '" data-visit="' + key + '" data-s="' + k + '" aria-pressed="' + on + '">' + STATUS[k].label + '</button>';
    }).join('');
    return '<section class="card">' +
      '<p class="label"><span class="dot"></span>' + esc(title) + '</p>' +
      '<p class="big">' + esc(visitText(v)) + '</p>' + (v.moved ? '<p class="small">함께 쓰기에서 변경 합의된 일정이에요</p>' : '') +
      '<p class="desc">' + esc(s.otherLabel) + ' 집' + (s.place ? ' · 인계 장소: ' + esc(s.place) : '') + '</p>' +
      (canRecord
        ? '<p style="font-size:13px;font-weight:500;margin-top:4px">약속이 지켜졌나요?</p><div class="grid3">' + btns + '</div>' +
          '<button class="btn link" data-memo="' + key + '">' + (r && r.memo ? '메모: ' + esc(r.memo) : '메모 남기기 (사유, 시각)') + '</button>'
        : '<p class="small">약속 날이 되면 여기서 기록할 수 있어요.</p>') +
      '</section>';
  }

  function supportCard() {
    var t = today();
    var key = ym(t);
    var due = dueDate(key);
    var list = pays(key), paid = paidFor(key);
    var state;
    if (paid >= db.setup.supportAmount) state = '<span class="tag ok">' + fmtMD(parse(list[list.length - 1].date)) + ' 받음</span>';
    else if (paid > 0) state = '<span class="tag warn">' + won(paid) + ' 일부 받음</span>';
    else if (dayDiff(due, t) > 0) state = '<span class="tag bad">' + dayDiff(due, t) + '일 지남</span>';
    else state = '<span class="small">' + due.getDate() + '일 예정</span>';
    return '<section class="card">' +
      '<p class="label"><span class="dot g"></span>양육비</p>' +
      '<div class="row"><p style="font-size:17px;font-weight:700">' + monthLabel(key) + ' ' + won(db.setup.supportAmount) + '</p>' + state + '</div>' +
      '<p class="desc">입금되면 한 번만 눌러 주세요. 날짜와 금액이 남아요.</p>' +
      '<button class="btn outline" data-pay="' + key + '">입금 확인 기록하기</button>' +
      '</section>';
  }

  function renderToday() {
    var s = db.setup, t = today();
    var cur = visitAt(t);
    var parts = [];
    parts.push('<div class="head"><div><p class="eyebrow">' + fmtMDW(t) + '</p><h1>오늘, ' + esc(josa(s.childName || '아이', '은', '는')) + '</h1></div>' +
      '<a class="pill" href="#/settings" aria-label="협의서와 설정">설정</a></div>');

    if (cur) parts.push(visitCard(cur, '면접교섭 약속 · 오늘'));
    else {
      var pv = prevVisit(t);
      if (pv && dayDiff(pv.start, t) >= 0 && !db.visits[pv.key]) parts.push(visitCard(pv, '지난 약속 · 아직 기록 안 됨'));
      var nv = nextVisit(t);
      if (nv) {
        var dd = dayDiff(t, nv.start);
        parts.push('<section class="card"><p class="label"><span class="dot"></span>다음 면접교섭</p>' +
          '<p class="big">' + (dd === 1 ? '내일' : dd + '일 뒤') + ', ' + esc(visitText(nv)) + '</p>' +
          '<p class="desc">' + esc(s.otherLabel) + ' 집' + (s.place ? ' · 인계 장소: ' + esc(s.place) : '') + '</p></section>');
      }
    }
    if (hasSupport()) parts.push(supportCard());

    var st = monthVisitStats(t.getFullYear(), t.getMonth() + 1);
    var ar = hasSupport() ? arrears(t) : null;
    parts.push('<section class="card soft"><div class="grid2">' +
      '<div class="stat"><p class="k">이번 달 면접교섭</p><p class="v">' + st.kept + ' / ' + st.due + '회</p></div>' +
      (ar ? '<div class="stat"><p class="k">밀린 양육비</p><p class="v">' + won(ar.total) + '</p></div>' : '<div></div>') +
      '</div>' + (st.unrec ? '<p class="small">기록하지 않은 약속이 ' + st.unrec + '번 있어요. 달력에서 날짜를 눌러 기록할 수 있어요.</p>' : '') + '</section>');
    parts.push(localNote());
    view.innerHTML = parts.join('');
  }

  // ---------- 달력 ----------
  var calCursor = null;
  function renderCalendar() {
    var t = today();
    if (!calCursor) calCursor = { y: t.getFullYear(), m: t.getMonth() + 1 };
    var y = calCursor.y, m = calCursor.m;
    var firstDow = new Date(y, m - 1, 1).getDay();
    var n = lastDay(y, m);
    var cells = [];
    for (var i = 0; i < firstDow; i++) cells.push('<span></span>');
    for (var d = 1; d <= n; d++) {
      var date = new Date(y, m - 1, d, 12);
      var vs = visitAt(date);
      var cls = ['d'];
      if (date.getDay() === 0) cls.push('sun');
      var mk = '';
      if (vs) {
        cls.push('visit');
        var off = dayDiff(vs.start, date);
        if (off === 0 || date.getDay() === 0) cls.push('vs');
        if (off === vs.len || date.getDay() === 6) cls.push('ve');
        var r = db.visits[vs.key];
        if (off === 0 && r) mk = '<span class="mk" aria-hidden="true">' + STATUS[r.s].mark + '</span>';
      }
      if (hasSupport() && d === payDay(y, m) && dayDiff(parse(db.setup.supportStart + '-01'), date) >= 0) cls.push('pay');
      if (dayDiff(date, t) === 0) cls.push('today');
      var aria = fmtMDW(date) + (vs ? ', ' + db.setup.otherLabel + ' 집' : '') + (cls.indexOf('pay') >= 0 ? ', 양육비 날' : '');
      cells.push('<button class="' + cls.join(' ') + '" data-day="' + iso(date) + '" aria-label="' + esc(aria) + '">' + d + mk + '</button>');
    }
    var st = monthVisitStats(y, m);
    view.innerHTML =
      '<div class="head"><div><p class="eyebrow">협의서로 만든 약속 달력</p><h1>' + y + '년 ' + m + '월</h1></div>' +
      '<div style="display:flex;gap:6px"><button class="btn" data-cal="-1" aria-label="이전 달" style="width:48px;padding:0">‹</button>' +
      '<button class="btn" data-cal="1" aria-label="다음 달" style="width:48px;padding:0">›</button></div></div>' +
      '<section class="cal"><div class="dow">' + DOW.map(function (w, i) { return '<span' + (i === 0 ? ' style="color:var(--sun)"' : '') + '>' + w + '</span>'; }).join('') + '</div>' +
      '<div class="days">' + cells.join('') + '</div></section>' +
      '<div class="legend"><span><i class="sw"></i>' + esc(db.setup.otherLabel) + ' 집</span>' + (hasSupport() ? '<span><i class="sw pay"></i>양육비 날</span>' : '') + '<span>✓ 지켜짐 · △ 늦음 · ✕ 안 됨</span></div>' +
      '<section class="card"><p class="small">이 달의 약속</p><p class="big">' + esc(ruleText()) + '</p>' +
      '<p class="desc">지난 약속 ' + st.due + '번 중 ' + st.kept + '번 지켜졌어요' + (st.unrec ? ' (기록 안 함 ' + st.unrec + '번)' : '') + '.</p></section>' +
      '<p class="small">날짜를 누르면 그날 약속을 기록할 수 있어요.</p>';
  }

  function openDay(dateStr) {
    var date = parse(dateStr);
    var vs = visitAt(date);
    var key = ym(date);
    var isPay = hasSupport() && date.getDate() === payDay(date.getFullYear(), date.getMonth() + 1) && dayDiff(parse(db.setup.supportStart + '-01'), date) >= 0;
    var html = '<div class="row"><h2>' + fmtMDW(date) + '</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>';
    if (vs) html += visitCard(vs, '면접교섭 약속');
    if (isPay) {
      html += '<section class="card"><p class="label"><span class="dot g"></span>양육비 날</p><p class="big">' + monthLabel(key) + ' ' + won(db.setup.supportAmount) + '</p>' +
        pays(key).map(function (e) { return '<p class="desc">' + fmtMD(parse(e.date)) + '에 ' + won(e.amount) + ' 받음</p>'; }).join('') +
        '<button class="btn outline" data-pay="' + key + '">입금 기록하기</button></section>';
    }
    if (!vs && !isPay) html += '<p class="desc">이날은 약속이 없어요.</p>';
    sheet(html, function (el, close) {
      el.addEventListener('click', function (e) {
        if (e.target.closest('[data-visit],[data-memo],[data-pay]')) { close(); }
      });
    });
  }

  // ---------- 돈 ----------
  // 입금은 달마다 여러 번 쌓인다: db.payments['2026-12'] = [{date, amount, memo, at}, ...]
  function monthsShown(t) {
    var set = {};
    monthsOwed(t).forEach(function (k) { set[k] = 1; });
    Object.keys(db.payments).forEach(function (k) { if (pays(k).length) set[k] = 1; });
    return Object.keys(set).sort().reverse();
  }
  function payRow(k, e, i) {
    var due = dueDate(k), late = dayDiff(due, parse(e.date));
    return '<button class="entry" data-entry="' + k + '|' + i + '">' +
      '<span>' + fmtMD(parse(e.date)) + ' 입금' + (late > 0 ? ' <span class="small">(' + late + '일 늦음)</span>' : '') +
      (e.memo ? '<span class="small" style="display:block">' + esc(e.memo) + '</span>' : '') + '</span>' +
      '<b>' + won(e.amount) + '</b></button>';
  }
  function renderMoney() {
    if (!hasSupport()) {
      view.innerHTML = '<div><p class="eyebrow">양육비 기록</p><h1>양육비</h1></div>' +
        '<section class="card"><p class="desc">협의서에 양육비 금액과 날짜를 넣으면 매달 입금 여부를 기록할 수 있어요.</p>' +
        '<a class="btn primary" href="#/settings">협의서 내용 넣기</a></section>' + reportCard();
      return;
    }
    var t = today(), amt = db.setup.supportAmount;
    var yr = t.getFullYear();
    var months = monthsShown(t);
    var yrMonths = months.filter(function (k) { return k.indexOf(yr + '-') === 0; });
    var promised = yrMonths.length * amt;
    var got = yrMonths.reduce(function (a, k) { return a + Math.min(paidFor(k), amt); }, 0);
    var ar = arrears(t);
    var groups = months.slice(0, 36).map(function (k) {
      var list = pays(k), paid = paidFor(k), due = dueDate(k), tag;
      if (paid >= amt) tag = '<span class="tag ok">다 받음</span>';
      else if (paid > 0) tag = '<span class="tag warn">' + won(amt - paid) + ' 부족</span>';
      else if (dayDiff(due, t) > 0) tag = '<span class="tag bad">못 받음</span>';
      else tag = '<span class="tag none">' + due.getDate() + '일 예정</span>';
      return '<section class="month">' +
        '<div class="row"><p style="font-size:15px;font-weight:700">' + ymParse(k).y + '년 ' + monthLabel(k) + '</p>' + tag + '</div>' +
        (list.length ? list.map(function (e, i) { return payRow(k, e, i); }).join('')
          : '<p class="small" style="padding:8px 0 2px">입금 기록 없음 · ' + fmtMD(due) + ' 예정' + (dayDiff(due, t) > 0 ? '이었음' : '') + '</p>') +
        '</section>';
    }).join('');
    view.innerHTML =
      '<div><p class="eyebrow">양육비 기록</p><h1>' + yr + '년 양육비</h1></div>' +
      '<section class="card dark"><div class="grid2">' +
      '<div class="stat"><p class="k">약속 금액 (' + yrMonths.length + '개월)</p><p class="v">' + won(promised) + '</p></div>' +
      '<div class="stat"><p class="k">받은 금액</p><p class="v">' + won(got) + '</p></div></div>' +
      '<div class="row" style="border-top:1px solid rgba(255,255,255,.25);padding-top:10px;font-size:14px"><span>밀린 금액 (전체)</span><b>' + won(ar.total) + '</b></div></section>' +
      '<button class="btn primary" data-pay="' + ym(t) + '">입금 기록하기</button>' +
      (groups ? '<div class="list months">' + groups + '</div>' : '<p class="desc">아직 기록이 없어요. 입금되면 위 버튼으로 남겨 주세요.</p>') +
      reportCard();
  }
  function reportCard() {
    return '<section class="card soft"><h2>기록 리포트 PDF</h2>' +
      '<p class="desc">입금·면접교섭 기록을 날짜순으로 정리해 드려요. 준비 중이에요.</p>' +
      '<p class="small">리포트를 증거로 쓸 수 있는지는 법원이 판단해요.</p></section>';
  }

  function monthOptions(sel) {
    var st = ymParse(db.setup.supportStart), t = today();
    var end = { y: t.getFullYear(), m: t.getMonth() + 2 };
    if (end.m > 12) { end.m = 1; end.y++; }
    var out = [], y = st.y, m = st.m;
    for (var g = 0; g < 240; g++) {
      out.push(y + '-' + pad(m));
      if (y === end.y && m === end.m) break;
      m++; if (m > 12) { m = 1; y++; }
    }
    if (out.indexOf(sel) < 0) out.push(sel);
    return out.sort().reverse().map(function (k) {
      return '<option value="' + k + '"' + (k === sel ? ' selected' : '') + '>' + ymParse(k).y + '년 ' + monthLabel(k) + '</option>';
    }).join('');
  }
  // idx가 없으면 새 입금을 추가, 있으면 그 기록을 고치거나 지운다
  function openPay(key, idx) {
    var editing = idx != null;
    var e = editing ? pays(key)[idx] : null;
    var remain = Math.max(0, db.setup.supportAmount - paidFor(key));
    sheet('<div class="row"><h2>' + (editing ? '입금 기록 고치기' : '입금 기록하기') + '</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>' +
      '<form id="payf" class="card" style="gap:14px">' +
      '<div class="field"><label for="pk">어느 달 양육비인가요</label><select id="pk"' + (editing ? ' disabled' : '') + '>' + monthOptions(key) + '</select></div>' +
      '<div class="field"><label for="pd">입금된 날짜</label><input id="pd" type="date" required value="' + (e ? e.date : iso(today())) + '"></div>' +
      '<div class="field"><label for="pa">입금된 금액(원)</label><input id="pa" type="number" inputmode="numeric" min="1" step="1" required value="' + (e ? e.amount : (remain || db.setup.supportAmount)) + '"></div>' +
      '<div class="field"><label for="pm">메모 (선택)</label><input id="pm" maxlength="200" value="' + esc(e ? e.memo : '') + '" placeholder="예: 학원비 포함, 두 번에 나눠 입금"></div>' +
      '<button class="btn primary" type="submit">저장</button>' +
      (editing ? '<button class="btn danger" type="button" id="pdel">이 기록 지우기</button>' : '') +
      '</form>', function (el, close) {
        var pk = el.querySelector('#pk'), pa = el.querySelector('#pa');
        if (!editing) pk.addEventListener('change', function () {
          var r = Math.max(0, db.setup.supportAmount - paidFor(pk.value));
          pa.value = r || db.setup.supportAmount;
        });
        el.querySelector('#payf').addEventListener('submit', function (ev) {
          ev.preventDefault();
          var amt = Math.max(0, Math.round(+pa.value || 0));
          if (!amt) return toast('금액을 넣어 주세요');
          var rec = { date: el.querySelector('#pd').value, amount: amt, memo: el.querySelector('#pm').value.trim(), at: new Date().toISOString() };
          if (editing) { rec.at = e.at; rec.editedAt = new Date().toISOString(); db.payments[key][idx] = rec; }
          else { var k = pk.value; db.payments[k] = pays(k).concat([rec]); }
          Object.keys(db.payments).forEach(function (k) { db.payments[k].sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; }); });
          save(); close(); render(); toast(editing ? '고쳤어요' : '입금 기록을 남겼어요');
        });
        var del = el.querySelector('#pdel');
        if (del) del.addEventListener('click', function () {
          db.payments[key].splice(idx, 1);
          if (!db.payments[key].length) delete db.payments[key];
          save(); close(); render(); toast('기록을 지웠어요');
        });
      });
  }

  function setVisit(key, s) {
    var r = db.visits[key] || {};
    if (r.s === s) { delete db.visits[key]; save(); render(); toast('기록을 취소했어요'); return; }
    r.s = s; r.at = new Date().toISOString();
    db.visits[key] = r; save(); render(); toast(STATUS[s].short + '으로 기록했어요');
  }
  function openMemo(key) {
    var r = db.visits[key] || {};
    sheet('<div class="row"><h2>' + fmtMD(parse(key)) + ' 약속 메모</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>' +
      '<form id="mf" class="card"><div class="field"><label for="mm">무슨 일이 있었나요?</label>' +
      '<textarea id="mm" maxlength="500" placeholder="예: 18:40 도착, 미리 연락 없었음">' + esc(r.memo || '') + '</textarea>' +
      '<p class="hint">있었던 사실과 시각 위주로 적어 두면 나중에 보기 좋아요.</p></div>' +
      '<button class="btn primary" type="submit">저장</button></form>', function (el, close) {
        el.querySelector('#mf').addEventListener('submit', function (e) {
          e.preventDefault();
          var v = el.querySelector('#mm').value.trim();
          var rr = db.visits[key] || {};
          rr.memo = v; rr.memoAt = new Date().toISOString();
          if (!rr.s && !v) delete db.visits[key]; else db.visits[key] = rr;
          save(); close(); render(); toast('메모를 남겼어요');
        });
      });
  }

  // ---------- 함께 쓰기: 초대, 고칠 수 없는 대화, 일정 변경 제안 ----------
  // 서버에는 함께 쓰기를 시작한 뒤의 대화·변경 제안과 기본 약속(아이 이름, 교대 일정)만 간다.
  // 양육비 금액, 혼자 남긴 기록, 아이 정보는 보내지 않는다.
  var HARSH = ['가만 안', '가만두지', '진짜 왜', '맨날', '도대체', '똑바로', '책임져', '정신 차', '어이없', '미쳤', '짜증', '네가 뭔데', '니가', '너 때문', '당신 때문', '한심', '거짓말', '고소할', '신고할', '두고 봐', '애 아빠라는', '애 엄마라는', '제정신'];
  function harsh(text) {
    return HARSH.filter(function (w) { return text.indexOf(w) >= 0; });
  }
  function myLabel() { return db.setup && db.setup.otherLabel === '엄마' ? '아빠' : '엄마'; }
  function sharedSchedule() {
    var s = db.setup;
    return { childName: s.childName, otherLabel: s.otherLabel, cycle: s.cycle, firstVisit: s.firstVisit, startTime: s.startTime, endTime: s.endTime, lengthDays: s.lengthDays, place: s.place };
  }
  function api(method, path, body) {
    var f = db.family;
    var headers = { 'content-type': 'application/json' };
    if (f && f.token) headers.authorization = 'Bearer ' + f.token;
    return fetch(path, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || ('HTTP ' + r.status)); e.status = r.status; throw e; }
        return d;
      });
    });
  }
  function famPath(p) { return '/api/families/' + db.family.id + p; }
  function joined() { return db.family && db.family.members && db.family.members.length >= 2; }
  function computeOverrides() {
    var ov = {};
    (db.family.proposals || []).forEach(function (p) { if (p.status === 'accepted') ov[p.payload.key] = p.payload; });
    db.family.overrides = ov;
  }
  var syncing = false;
  function sync() {
    if (!db.family || !db.family.token || syncing) return Promise.resolve();
    syncing = true;
    var f = db.family;
    return api('GET', famPath('/state?since=' + (f.lastSeq || 0))).then(function (d) {
      f.members = d.members; f.me = d.me; f.proposals = d.proposals;
      f.messages = (f.messages || []).concat(d.messages || []);
      if (f.messages.length) f.lastSeq = f.messages[f.messages.length - 1].seq;
      var reads = {};
      (d.reads || []).forEach(function (r) { reads[r.seq] = r.read_at; });
      f.messages.forEach(function (m) { if (reads[m.seq]) m.read_at = reads[m.seq]; });
      computeOverrides();
      save();
      syncing = false;
      updateBadge();
    }).catch(function (e) {
      syncing = false;
      if (e.status === 401 || e.status === 404) { f.lost = true; save(); }
      throw e;
    });
  }
  function unread() {
    var f = db.family;
    if (!f || !f.me) return 0;
    return (f.messages || []).filter(function (m) { return m.seq > (f.seenSeq || 0) && m.sender !== f.me.id && m.sender !== 0; }).length;
  }
  function updateBadge() {
    var a = tabs.querySelector('[data-tab=chat]');
    var n = unread();
    a.classList.toggle('badge', n > 0 && route() !== 'chat');
    a.setAttribute('aria-label', n > 0 ? '대화, 새 메시지 ' + n + '개' : '대화');
  }
  function hm(isoStr) { var d = new Date(isoStr); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fullTime(isoStr) { var d = new Date(isoStr); return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }

  function introHtml() {
    return '<ul class="plain">' +
      '<li>보낸 시각과 읽은 시각이 남고, 수정·삭제가 안 돼요</li>' +
      '<li>일정 변경은 한쪽이 제안하고 상대가 수락해야 달력에 반영돼요</li>' +
      '<li>보내기 전에 날 선 표현이 있으면 알려 드려요. 문장은 직접 고쳐요</li></ul>';
  }
  function consentHtml() {
    return '<label style="display:flex;gap:10px;align-items:flex-start;font-size:13px;line-height:1.55;color:var(--sub)">' +
      '<input type="checkbox" id="agreeSrv" style="width:22px;min-height:22px;height:22px;margin-top:1px;flex:none">' +
      '<span>함께 쓰기를 하면 대화, 일정 변경 기록, 기본 약속(아이 이름·교대 일정)이 서버에 저장돼요. 양육비 금액과 혼자 남긴 기록은 보내지 않아요. <a href="/privacy.html" target="_blank" rel="noopener">개인정보 처리방침</a>에 동의해요.</span></label>';
  }
  function inviteLink() {
    var f = db.family;
    return location.origin + '/#/join/' + f.id + '.' + f.invite.code;
  }

  function renderChat() {
    var f = db.family;
    if (!f) {
      view.innerHTML = '<div><p class="eyebrow">함께 쓰기</p><h1>고칠 수 없는 대화</h1></div>' + introHtml() +
        '<section class="card soft"><div class="row"><h2>상대 부모를 초대하면 시작돼요</h2></div>' +
        '<p class="desc"><b>출시 기념으로 지금은 무료예요.</b> 유료로 바뀌기 전에 미리 알려 드릴게요.</p>' +
        consentHtml() + '<button class="btn primary" id="mkInvite">초대 링크 만들기</button></section>';
      view.querySelector('#mkInvite').addEventListener('click', function () {
        if (!view.querySelector('#agreeSrv').checked) return toast('서버 저장 안내에 동의해 주세요');
        var btn = this; btn.disabled = true;
        api('POST', '/api/families', { label: myLabel(), schedule: sharedSchedule() }).then(function (d) {
          db.family = { id: d.familyId, token: d.token, memberId: d.memberId, invite: d.invite, members: [{ id: d.memberId, label: myLabel() }], messages: [], proposals: [], lastSeq: 0, consentAt: new Date().toISOString() };
          save(); render();
        }).catch(function () { btn.disabled = false; toast('연결이 안 돼요. 잠시 뒤 다시 해 주세요'); });
      });
      return;
    }
    if (f.lost) {
      view.innerHTML = '<div><p class="eyebrow">함께 쓰기</p><h1>연결이 끊겼어요</h1></div>' +
        '<section class="card"><p class="desc">이 대화방에 더 이상 들어갈 수 없어요. 상대가 대화방을 정리했거나 이 기기의 연결 정보가 바뀌었을 수 있어요.</p>' +
        '<button class="btn outline" id="forget">이 기기에서 대화방 지우기</button></section>';
      view.querySelector('#forget').addEventListener('click', function () { db.family = null; save(); render(); });
      return;
    }
    if (!joined()) {
      var has = f.invite && f.invite.code && new Date(f.invite.expiresAt) > new Date();
      view.innerHTML = '<div><p class="eyebrow">함께 쓰기</p><h1>상대를 기다리는 중</h1></div>' +
        '<section class="card"><h2>초대 링크</h2>' +
        (has ? '<p class="desc" style="word-break:break-all;background:var(--soft);padding:10px 12px;border-radius:10px;font-size:13px">' + esc(inviteLink()) + '</p>' +
          '<p class="small">' + fmtMD(new Date(f.invite.expiresAt)) + '까지 한 번 쓸 수 있어요. 카카오톡이나 문자로 상대에게 보내 주세요.</p>' +
          '<div class="grid2"><button class="btn primary" id="share">보내기</button><button class="btn outline" id="copy">링크 복사</button></div>'
          : '<p class="desc">초대 링크가 만료됐어요.</p>') +
        '<button class="btn link" id="renew">새 링크 만들기</button></section>' +
        '<section class="card soft"><p class="desc">상대가 링크를 열고 수락하면 여기에서 대화와 일정 변경 제안을 쓸 수 있어요.</p>' +
        '<button class="btn" id="refresh">수락했는지 확인하기</button></section>' + leaveHtml();
      if (has) {
        view.querySelector('#share').addEventListener('click', function () {
          var text = (db.setup.childName ? db.setup.childName + ' ' : '') + '약속 달력을 같이 쓰자고 초대했어요. 약속별에서 열어 주세요.';
          if (navigator.share) navigator.share({ title: '약속별 초대', text: text, url: inviteLink() }).catch(function () {});
          else copyText(inviteLink());
        });
        view.querySelector('#copy').addEventListener('click', function () { copyText(inviteLink()); });
      }
      view.querySelector('#renew').addEventListener('click', function () {
        api('POST', famPath('/invite')).then(function (d) { f.invite = d; save(); render(); toast('새 링크를 만들었어요'); }).catch(function () { toast('연결이 안 돼요'); });
      });
      view.querySelector('#refresh').addEventListener('click', function () { sync().then(function () { render(); if (!joined()) toast('아직 수락 전이에요'); }).catch(function () { render(); }); });
      bindLeave();
      return;
    }
    renderThread();
  }
  function leaveHtml() { return '<button class="btn link" id="leave" style="color:var(--red)">함께 쓰기 그만두기</button>'; }
  function bindLeave() {
    var b = view.querySelector('#leave');
    if (!b) return;
    b.addEventListener('click', function () {
      sheet('<h2>함께 쓰기를 그만둘까요?</h2><p class="desc">이 기기에서 대화방에 더 이상 들어갈 수 없어요. 이미 보낸 메시지는 고칠 수 없는 기록이라, 상대가 남아 있으면 상대 쪽에는 그대로 남아요. 두 사람 모두 그만두면 서버의 대화 기록이 모두 지워져요.</p>' +
        '<button class="btn danger" id="yesLeave">그만두기</button><button class="btn" data-close>취소</button>', function (el, close) {
          el.querySelector('#yesLeave').addEventListener('click', function () {
            api('POST', famPath('/leave')).catch(function () {}).then(function () { db.family = null; save(); close(); render(); toast('함께 쓰기를 그만뒀어요'); });
          });
        });
    });
  }
  function copyText(t) {
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { toast('링크를 복사했어요'); }, function () { toast('복사가 안 돼요. 길게 눌러 복사해 주세요'); });
    else toast('길게 눌러 복사해 주세요');
  }

  function propText(p) {
    var orig = parse(p.key);
    var a = fmtMD(orig) + '(' + DOW[orig.getDay()] + ') 약속';
    if (p.cancel) return a + ' 취소';
    return a + ' → ' + visitText({ start: parse(p.date), startTime: p.startTime, endTime: p.endTime, len: db.setup.lengthDays });
  }
  var STATUS_TXT = { pending: '답을 기다리는 중', accepted: '수락됨 · 달력에 반영', declined: '거절됨', withdrawn: '제안 철회' };

  function renderThread() {
    var f = db.family, me = f.me ? f.me.id : f.memberId;
    var other = (f.members || []).filter(function (m) { return m.id !== me; })[0];
    var pmap = {};
    (f.proposals || []).forEach(function (p) { pmap[p.created_seq] = p; });
    var lastDay = '';
    var items = (f.messages || []).map(function (m) {
      var out = '';
      var day = new Date(m.sent_at);
      var dk = iso(day);
      if (dk !== lastDay) { out += '<p class="small" style="text-align:center">' + fmtMDW(day) + '</p>'; lastDay = dk; }
      if (m.kind === 'system') return out + '<p class="small" style="text-align:center">' + esc(m.body) + '</p>';
      if (m.kind === 'decision') {
        var dd = JSON.parse(m.body);
        return out + '<p class="small" style="text-align:center">' + (m.sender === me ? '내가' : esc(other ? other.label : '상대') + '가') + ' 제안을 ' + ({ accepted: '수락했어요', declined: '거절했어요', withdrawn: '철회했어요' }[dd.status] || '') + ' · ' + hm(m.sent_at) + '</p>';
      }
      var mine = m.sender === me;
      var meta = '보냄 ' + hm(m.sent_at) + ' · ' + (m.read_at ? '읽음 ' + hm(m.read_at).split(' ')[1] : (mine ? '아직 안 읽음' : '')) + ' · #' + m.hash.slice(0, 4);
      if (m.kind === 'proposal') {
        var p = pmap[m.seq], pl = JSON.parse(m.body);
        var st = p ? p.status : 'pending';
        var acts = '';
        if (p && st === 'pending') {
          acts = mine ? '<button class="btn" data-withdraw="' + p.id + '" style="min-height:44px">제안 철회</button>'
            : '<div class="grid2"><button class="btn primary" data-accept="' + p.id + '" style="min-height:44px">수락</button><button class="btn" data-decline="' + p.id + '" style="min-height:44px">거절</button></div>';
        }
        return out + '<div style="display:flex;flex-direction:column;align-items:center">' +
          '<div class="card" style="padding:14px;gap:8px;width:100%;max-width:320px">' +
          '<p class="small">' + (mine ? '내가 보낸' : esc(other ? other.label : '상대') + '가 보낸') + ' 일정 변경 제안</p>' +
          '<p style="font-size:15px;font-weight:700;line-height:1.45">' + esc(propText(pl)) + '</p>' +
          (pl.note ? '<p class="desc">' + esc(pl.note) + '</p>' : '') +
          '<span class="tag ' + (st === 'accepted' ? 'ok' : st === 'pending' ? 'warn' : 'none') + '" style="align-self:flex-start">' + STATUS_TXT[st] + '</span>' + acts +
          '</div><button class="btn link" data-msg="' + m.seq + '" style="min-height:32px;font-size:11px;color:var(--muted)">' + meta + '</button></div>';
      }
      return out + '<div style="display:flex;flex-direction:column;align-items:' + (mine ? 'flex-end' : 'flex-start') + '">' +
        '<button data-msg="' + m.seq + '" class="bubble' + (mine ? ' mine' : '') + '">' + esc(m.body) + '</button>' +
        '<p class="small" style="margin:4px 4px 0;font-size:11px">' + meta + '</p></div>';
    }).join('');
    view.innerHTML =
      '<div class="head"><div><p class="eyebrow">' + esc(other ? other.label : '상대') + '와의 대화</p><h1>고칠 수 없는 대화</h1></div>' +
      '<span class="pill lock" style="color:var(--green-d);background:var(--green-l)">' + LOCK + '수정·삭제 불가</span></div>' +
      '<div id="thread" style="display:flex;flex-direction:column;gap:12px">' + (items || '<p class="desc">첫 메시지를 보내 보세요. 보낸 뒤에는 고칠 수 없어요.</p>') + '</div>' +
      '<div id="warn"></div>' +
      '<form id="cf" class="composer"><label for="ct" class="sr">메시지</label>' +
      '<textarea id="ct" rows="2" maxlength="2000" placeholder="메시지 입력 (보낸 뒤에는 고칠 수 없어요)">' + esc(f.draft || '') + '</textarea>' +
      '<div class="grid2"><button type="button" class="btn outline" id="propose">일정 변경 제안</button><button class="btn primary" type="submit">보내기</button></div></form>' +
      '<div class="row"><button class="btn link" id="verify">기록이 바뀌지 않았는지 확인</button>' + leaveHtml() + '</div>';
    f.seenSeq = f.lastSeq || 0; save(); updateBadge();
    var ct = view.querySelector('#ct');
    ct.addEventListener('input', function () { f.draft = ct.value; save(); view.querySelector('#warn').innerHTML = ''; });
    view.querySelector('#cf').addEventListener('submit', function (e) {
      e.preventDefault();
      var text = ct.value.trim();
      if (!text) return;
      var hits = harsh(text);
      if (hits.length && !f.warnedFor) {
        f.warnedFor = text;
        view.querySelector('#warn').innerHTML = '<section class="card" style="background:#FBF3E8;border:1px solid #EBCFAE;box-shadow:none">' +
          '<h2 style="color:#7A4A1E">보내기 전에 한 번만 볼까요?</h2>' +
          '<p class="desc">“' + esc(hits.join('”, “')) + '” 부분이 상대에게 날 서게 들릴 수 있어요. 보낸 뒤에는 고칠 수 없어요. 고치고 싶으면 위 칸에서 직접 고쳐 주세요.</p>' +
          '<button class="btn" id="sendAnyway">그대로 보내기</button></section>';
        view.querySelector('#sendAnyway').addEventListener('click', function () { doSend(text); });
        return;
      }
      doSend(text);
    });
    function doSend(text) {
      f.warnedFor = null;
      api('POST', famPath('/messages'), { text: text }).then(function () {
        f.draft = ''; save(); return sync();
      }).then(render).catch(function () { toast('보내지 못했어요. 연결을 확인해 주세요'); });
    }
    view.querySelector('#propose').addEventListener('click', openPropose);
    view.querySelector('#verify').addEventListener('click', function () {
      api('GET', famPath('/verify')).then(function (d) {
        toast(d.ok ? '메시지 ' + d.count + '개, 바뀐 곳 없어요' : d.brokenAt + '번째 메시지부터 기록이 맞지 않아요');
      }).catch(function () { toast('연결이 안 돼요'); });
    });
    bindLeave();
    var th = view.querySelector('#thread');
    if (th.lastElementChild) th.lastElementChild.scrollIntoView({ block: 'end' });
  }

  function decide(id, accept, withdraw) {
    api('POST', famPath('/proposals/' + id), { accept: accept && !withdraw }).then(sync).then(function () {
      render(); toast(withdraw ? '제안을 철회했어요' : accept ? '수락했어요. 달력에 반영됐어요' : '거절했어요');
    }).catch(function () { toast('처리하지 못했어요'); });
  }

  function openMsg(seq) {
    var m = (db.family.messages || []).filter(function (x) { return x.seq === +seq; })[0];
    if (!m) return;
    sheet('<div class="row"><h2>이 메시지는 고칠 수 없어요</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>' +
      '<section class="card"><p class="desc">보낸 시각 ' + fullTime(m.sent_at) + '<br>읽은 시각 ' + (m.read_at ? fullTime(m.read_at) : '아직 안 읽음') + '<br>순번 ' + m.seq + '번째</p>' +
      '<p class="small" style="word-break:break-all">고유번호 ' + m.hash + '<br>앞 메시지 번호 ' + (m.prev_hash === 'genesis' ? '없음 (첫 메시지)' : m.prev_hash) + '</p>' +
      '<p class="small">메시지마다 앞 메시지와 이어진 고유번호가 붙어서, 한 글자라도 바뀌면 번호가 맞지 않아요.</p></section>');
  }

  function openPropose() {
    var t = today();
    var ups = visitsStartingIn(t, addDays(t, 90)).filter(function (v) { return !v.moved; }).slice(0, 8);
    if (!ups.length) return toast('앞으로 90일 안에 바꿀 약속이 없어요');
    var s = db.setup;
    sheet('<div class="row"><h2>일정 변경 제안</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>' +
      '<form id="pf" class="card" style="gap:14px">' +
      '<div class="field"><label for="pk">바꿀 약속</label><select id="pk">' + ups.map(function (v) { return '<option value="' + v.key + '">' + esc(visitText(v)) + '</option>'; }).join('') + '</select></div>' +
      '<div class="seg" role="radiogroup"><label><input type="radio" name="pt" value="move" checked><span>날짜·시각 바꾸기</span></label><label><input type="radio" name="pt" value="cancel"><span>이번 회차 취소</span></label></div>' +
      '<div id="mv" style="display:flex;flex-direction:column;gap:14px">' +
      '<div class="field"><label for="pd2">새 시작일</label><input id="pd2" type="date" value="' + ups[0].key + '"></div>' +
      '<div class="grid2"><div class="field"><label for="ps">시작 시각</label><input id="ps" type="time" value="' + s.startTime + '"></div>' +
      '<div class="field"><label for="pe">끝나는 시각</label><input id="pe" type="time" value="' + s.endTime + '"></div></div></div>' +
      '<div class="field"><label for="pn">사유 (선택)</label><input id="pn" maxlength="300" placeholder="예: 학교 행사가 있어서요"></div>' +
      '<p class="small">상대가 수락하면 두 사람 달력에 같이 반영되고, 제안과 답은 대화에 그대로 남아요.</p>' +
      '<button class="btn primary" type="submit">제안 보내기</button></form>', function (el, close) {
        var pk = el.querySelector('#pk'), pd = el.querySelector('#pd2');
        pk.addEventListener('change', function () { pd.value = pk.value; });
        Array.prototype.forEach.call(el.querySelectorAll('input[name=pt]'), function (r) {
          r.addEventListener('change', function () { el.querySelector('#mv').style.display = r.value === 'cancel' && r.checked ? 'none' : 'flex'; });
        });
        el.querySelector('#pf').addEventListener('submit', function (e) {
          e.preventDefault();
          var cancel = el.querySelector('input[name=pt]:checked').value === 'cancel';
          var body = { key: pk.value, cancel: cancel, note: el.querySelector('#pn').value.trim() };
          if (!cancel) { body.date = pd.value; body.startTime = el.querySelector('#ps').value; body.endTime = el.querySelector('#pe').value; }
          api('POST', famPath('/proposals'), body).then(sync).then(function () { close(); render(); toast('제안을 보냈어요'); }).catch(function () { toast('보내지 못했어요'); });
        });
      });
  }

  // 초대 받은 쪽: #/join/<familyId>.<code>
  function renderJoin() {
    var arg = (location.hash.split('/')[2] || '').split('.');
    var fid = arg[0], code = arg[1];
    if (!/^[0-9a-f]{32}$/.test(fid || '') || !code) { view.innerHTML = '<h1>초대 링크가 올바르지 않아요</h1>'; return; }
    if (db.family && db.family.id === fid) { location.hash = '#/chat'; return; }
    view.innerHTML = '<div><p class="eyebrow">약속별 초대</p><h1>확인하는 중이에요</h1></div>';
    api('GET', '/api/families/' + fid + '/peek?code=' + encodeURIComponent(code)).then(function (d) {
      view.innerHTML = '<div><p class="eyebrow">약속별 초대</p><h1>' + esc(d.inviter) + '가 ' + (d.childName ? esc(josa(d.childName, '이', '')) + ' ' : '') + '약속 달력을<br>함께 쓰자고 했어요</h1></div>' +
        '<p class="desc">약속별은 이혼 후 두 집에서 아이를 키우는 부모를 위한 기록장이에요. 수락하면 같은 약속 달력을 보고, 고칠 수 없는 대화로 이야기할 수 있어요.</p>' +
        introHtml() +
        (db.family ? '<p class="desc" style="color:var(--red)">이 기기는 이미 다른 대화방에 연결돼 있어요. 수락하면 그 연결은 이 기기에서 지워져요.</p>' : '') +
        '<section class="card soft">' + consentHtml() + '<button class="btn primary" id="doJoin">초대 수락하기</button></section>';
      view.querySelector('#doJoin').addEventListener('click', function () {
        if (!view.querySelector('#agreeSrv').checked) return toast('서버 저장 안내에 동의해 주세요');
        var btn = this; btn.disabled = true;
        db.family = null;
        api('POST', '/api/families/' + fid + '/join', { code: code }).then(function (r) {
          var sc = r.schedule || {};
          var old = db.setup || {};
          db.setup = {
            childName: sc.childName || old.childName || '', otherLabel: sc.otherLabel, cycle: sc.cycle, firstVisit: sc.firstVisit,
            startTime: sc.startTime, endTime: sc.endTime, lengthDays: sc.lengthDays, place: sc.place,
            supportAmount: old.supportAmount || 0, supportDay: old.supportDay || 25, supportStart: old.supportStart || ym(today())
          };
          db.family = { id: fid, token: r.token, memberId: r.memberId, members: [], messages: [], proposals: [], lastSeq: 0, consentAt: new Date().toISOString() };
          save();
          return sync();
        }).then(function () { toast('함께 쓰기를 시작했어요'); location.hash = '#/chat'; })
          .catch(function () { btn.disabled = false; toast('수락하지 못했어요. 잠시 뒤 다시 해 주세요'); });
      });
    }).catch(function () {
      view.innerHTML = '<div><p class="eyebrow">약속별 초대</p><h1>이 초대 링크는 쓸 수 없어요</h1></div>' +
        '<p class="desc">이미 쓰였거나 7일이 지나 만료됐어요. 초대한 분께 새 링크를 부탁해 주세요.</p>' +
        '<a class="btn primary" href="#/today">약속별 둘러보기</a>';
    });
  }

  // ---------- 아이 ----------
  var KID_FIELDS = [['school', '학교·반', '예: ○○초 2학년 3반'], ['academy', '학원·일정', '예: 피아노 월·수 16:00'], ['clothes', '옷 사이즈', '예: 130'], ['shoes', '신발 사이즈', '예: 200mm'], ['memo', '그 밖에 알아 둘 것', '']];
  var HEALTH_FIELDS = [['allergy', '알레르기', '예: 땅콩'], ['hospital', '다니는 병원', '예: ○○소아과'], ['meds', '먹는 약', '']];
  function renderKid() {
    var k = db.kid || {};
    var h = db.health;
    view.innerHTML =
      '<div><p class="eyebrow">아이 정보</p><h1>' + esc(db.setup.childName || '아이') + '</h1></div>' +
      '<form id="kf" class="card" style="gap:14px">' +
      KID_FIELDS.map(function (f) {
        return '<div class="field"><label for="k_' + f[0] + '">' + f[1] + '</label><input id="k_' + f[0] + '" name="' + f[0] + '" maxlength="200" value="' + esc(k[f[0]] || '') + '" placeholder="' + esc(f[2]) + '"></div>';
      }).join('') + '<button class="btn primary" type="submit">저장</button></form>' +
      '<section class="card"><div class="row"><h2>건강 정보</h2><span class="pill">별도 동의</span></div>' +
      (h && h.consentAt
        ? '<form id="hf" style="display:flex;flex-direction:column;gap:14px">' + HEALTH_FIELDS.map(function (f) {
            return '<div class="field"><label for="h_' + f[0] + '">' + f[1] + '</label><input id="h_' + f[0] + '" name="' + f[0] + '" maxlength="200" value="' + esc(h[f[0]] || '') + '" placeholder="' + esc(f[2]) + '"></div>';
          }).join('') + '<button class="btn primary" type="submit">저장</button>' +
          '<button class="btn danger" type="button" id="hrev">동의 철회하고 건강 정보 지우기</button></form>'
        : '<p class="desc">병원·알레르기·복용 약은 민감정보라 따로 동의를 받은 뒤에 적을 수 있어요. 적은 내용은 이 휴대폰에만 저장돼요.</p>' +
          '<button class="btn outline" id="hcon">동의하고 건강 정보 적기</button>') +
      '</section>' +
      '<p class="small">상대 부모와 함께 보려면 대화 탭에서 초대하세요 (유료, 준비 중).</p>';
    view.querySelector('#kf').addEventListener('submit', function (e) {
      e.preventDefault();
      var nk = {};
      KID_FIELDS.forEach(function (f) { nk[f[0]] = e.target.elements[f[0]].value.trim(); });
      db.kid = nk; save(); toast('저장했어요');
    });
    var con = view.querySelector('#hcon');
    if (con) con.addEventListener('click', function () {
      sheet('<h2>건강 정보 저장 동의</h2>' +
        '<p class="desc">아이의 알레르기, 다니는 병원, 먹는 약을 적어 둘 수 있어요. 이 정보는 이 휴대폰에만 저장되고 서버로 보내지 않아요. 언제든 동의를 철회하면 바로 지워져요.</p>' +
        '<button class="btn primary" id="agree">동의해요</button><button class="btn" data-close>나중에</button>', function (el, close) {
          el.querySelector('#agree').addEventListener('click', function () { db.health = { consentAt: new Date().toISOString() }; save(); close(); render(); });
        });
    });
    var hf = view.querySelector('#hf');
    if (hf) {
      hf.addEventListener('submit', function (e) {
        e.preventDefault();
        HEALTH_FIELDS.forEach(function (f) { db.health[f[0]] = e.target.elements[f[0]].value.trim(); });
        save(); toast('저장했어요');
      });
      view.querySelector('#hrev').addEventListener('click', function () { db.health = null; save(); render(); toast('건강 정보를 지웠어요'); });
    }
  }

  // ---------- 협의서 입력 / 설정 ----------
  function setupForm(isFirst) {
    var s = db.setup || {};
    var t = today();
    var len = s.lengthDays != null ? s.lengthDays : 2;
    var cyc = s.cycle || 14;
    function seg(name, opts, val) {
      return '<div class="seg" role="radiogroup">' + opts.map(function (o) {
        return '<label><input type="radio" name="' + name + '" value="' + o[0] + '"' + (String(val) === String(o[0]) ? ' checked' : '') + '><span>' + o[1] + '</span></label>';
      }).join('') + '</div>';
    }
    return '<form id="sf" style="display:flex;flex-direction:column;gap:16px">' +
      '<section class="card" style="gap:14px"><h2>아이와 상대 부모</h2>' +
      '<div class="field"><label for="cn">아이 이름 (별명도 괜찮아요)</label><input id="cn" name="childName" maxlength="20" value="' + esc(s.childName || '') + '" placeholder="예: 서윤"></div>' +
      '<div class="field"><label>아이와 따로 사는 부모</label><p class="hint">면접교섭 날 아이가 만나러 가는 쪽이에요.</p>' + seg('otherLabel', [['아빠', '아빠'], ['엄마', '엄마']], s.otherLabel || '아빠') + '</div></section>' +

      '<section class="card" style="gap:14px"><h2>면접교섭 약속</h2><p class="small">협의서나 조정조서에 적힌 대로 넣어 주세요.</p>' +
      '<div class="field"><label>얼마나 자주</label>' + seg('cycle', [[7, '매주'], [14, '격주'], [28, '4주마다']], cyc) + '</div>' +
      '<div class="field"><label for="fv">가장 가까운 약속 시작일</label><input id="fv" name="firstVisit" type="date" required value="' + (s.firstVisit || iso(t)) + '"><p class="hint">이 날짜의 요일을 기준으로 반복돼요.</p></div>' +
      '<div class="grid2"><div class="field"><label for="st">시작 시각</label><input id="st" name="startTime" type="time" required value="' + (s.startTime || '18:00') + '"></div>' +
      '<div class="field"><label for="et">끝나는 시각</label><input id="et" name="endTime" type="time" required value="' + (s.endTime || '19:00') + '"></div></div>' +
      '<div class="field"><label for="ld">며칠 동안</label><select id="ld" name="lengthDays">' +
      [[0, '당일'], [1, '1박 2일'], [2, '2박 3일'], [3, '3박 4일'], [4, '4박 5일'], [6, '6박 7일']].map(function (o) {
        return '<option value="' + o[0] + '"' + (len === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></div>' +
      '<div class="field"><label for="pl">인계 장소 (선택)</label><input id="pl" name="place" maxlength="40" value="' + esc(s.place || '') + '" placeholder="예: 아파트 정문 앞"></div></section>' +

      '<section class="card" style="gap:14px"><h2>양육비 약속</h2><p class="small">받지 않거나 정하지 않았다면 금액을 비워 두세요.</p>' +
      '<div class="grid2"><div class="field"><label for="sa">매달 금액(원)</label><input id="sa" name="supportAmount" type="number" inputmode="numeric" min="0" step="1" value="' + (s.supportAmount || '') + '" placeholder="예: 800000"></div>' +
      '<div class="field"><label for="sd">매달 며칠</label><input id="sd" name="supportDay" type="number" inputmode="numeric" min="1" max="31" value="' + (s.supportDay || 25) + '"></div></div>' +
      '<div class="field"><label for="ss">언제부터 (첫 달)</label><input id="ss" name="supportStart" type="month" value="' + (s.supportStart || ym(t)) + '"><p class="hint">이전 달부터 넣으면 밀린 금액을 함께 계산해요.</p></div></section>' +

      '<button class="btn primary" type="submit">' + (isFirst ? '약속 달력 만들기' : '저장') + '</button></form>';
  }
  function bindSetup(isFirst) {
    view.querySelector('#sf').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target.elements;
      var sa = Math.max(0, Math.round(+f.supportAmount.value || 0));
      var prevSetup = db.setup;
      db.setup = {
        childName: f.childName.value.trim(),
        otherLabel: f.otherLabel.value,
        cycle: +f.cycle.value,
        firstVisit: f.firstVisit.value,
        startTime: f.startTime.value,
        endTime: f.endTime.value,
        lengthDays: +f.lengthDays.value,
        place: f.place.value.trim(),
        supportAmount: sa,
        supportDay: Math.min(31, Math.max(1, +f.supportDay.value || 1)),
        supportStart: f.supportStart.value || ym(today())
      };
      if (db.family && joined() && prevSetup) {
        // 함께 쓰는 중에는 교대 일정을 혼자 바꾸지 않는다 (변경 제안으로)
        ['otherLabel', 'cycle', 'firstVisit', 'startTime', 'endTime', 'lengthDays'].forEach(function (k) { db.setup[k] = prevSetup[k]; });
        toast('함께 쓰는 중에는 일정을 대화 탭의 변경 제안으로 바꿔요');
      } else if (db.family && db.family.token) {
        api('POST', famPath('/schedule'), { schedule: sharedSchedule() }).catch(function () {});
      }
      save();
      if (!(db.family && joined() && prevSetup)) toast(isFirst ? '약속 달력을 만들었어요' : '저장했어요');
      location.hash = isFirst ? '#/calendar' : '#/today';
    });
  }
  function renderSetup() {
    view.innerHTML = '<div><p class="eyebrow">처음 한 번만</p><h1>약속을 적어 두면<br>달력이 만들어져요</h1></div>' +
      '<p class="desc">약속별은 이혼 후 두 집에서 아이를 키우는 부모를 위한 기록장이에요. 혼자 쓰는 기록은 무료이고, 이 휴대폰에만 저장돼요.</p>' +
      setupForm(true);
    bindSetup(true);
  }
  function renderSettings() {
    view.innerHTML = '<div class="head"><div><p class="eyebrow">설정</p><h1>협의서 내용</h1></div><a class="pill" href="#/today">닫기</a></div>' +
      setupForm(false) +
      '<section class="card"><h2>내 기록</h2><p class="desc">기록은 이 휴대폰 브라우저에만 있어요. 휴대폰을 바꾸거나 브라우저 데이터를 지우면 사라지니, 가끔 파일로 받아 두세요.</p>' +
      '<button class="btn outline" id="exp">기록 파일로 받기</button>' +
      '<label class="btn" for="imp" style="cursor:pointer">기록 파일 불러오기</label><input id="imp" type="file" accept="application/json,.json" style="display:none">' +
      '<button class="btn danger" id="wipe">모든 기록 지우기</button></section>' +
      '<p class="small">약속별은 기록 도구예요. 개별 사건의 법률 판단은 변호사나 법률구조공단에 문의하세요.</p>';
    bindSetup(false);
    view.querySelector('#exp').addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = '약속별-기록-' + iso(today()) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    view.querySelector('#imp').addEventListener('change', function (e) {
      var file = e.target.files[0];
      if (!file) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var d = JSON.parse(rd.result);
          if (!d || d.v !== 1 || !d.setup) throw new Error('bad');
          db = d; save(); toast('기록을 불러왔어요'); location.hash = '#/today';
        } catch (err) { toast('약속별 기록 파일이 아니에요'); }
      };
      rd.readAsText(file);
    });
    view.querySelector('#wipe').addEventListener('click', function () {
      sheet('<h2>모든 기록을 지울까요?</h2><p class="desc">약속, 입금, 메모, 아이 정보가 모두 지워지고 되돌릴 수 없어요. 먼저 기록 파일로 받아 두는 걸 권해요.</p>' +
        '<button class="btn danger" id="yes">모두 지우기</button><button class="btn" data-close>취소</button>', function (el, close) {
          el.querySelector('#yes').addEventListener('click', function () { localStorage.removeItem(KEY); db = blank(); close(); location.hash = '#/setup'; render(); });
        });
    });
  }

  // ---------- 라우터 ----------
  var ROUTES = { join: renderJoin, today: renderToday, calendar: renderCalendar, money: renderMoney, chat: renderChat, kid: renderKid, settings: renderSettings, setup: renderSetup };
  function route() {
    var r = (location.hash.replace(/^#\/?/, '') || 'today').split('?')[0].split('/')[0];
    if (!db.setup && r !== 'setup' && r !== 'join') r = 'setup';
    if (!ROUTES[r]) r = 'today';
    return r;
  }
  var lastRoute = null;
  function render() {
    var r = route();
    tabs.classList.toggle('hidden', r === 'setup' || r === 'join');
    Array.prototype.forEach.call(tabs.querySelectorAll('a'), function (a) {
      if (a.dataset.tab === r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    ROUTES[r]();
    if (r !== lastRoute) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); lastRoute = r; }
  }
  window.addEventListener('hashchange', render);
  // 대화 탭을 보고 있으면 8초마다, 아니면 1분마다 새 메시지·수락 여부를 가져온다
  var pollT = 0;
  setInterval(function () {
    if (!db.family || !db.family.token || db.family.lost || document.hidden) return;
    var onChat = route() === 'chat';
    pollT += 8;
    if (!onChat && pollT < 60) return;
    pollT = 0;
    var before = db.family.lastSeq + ':' + JSON.stringify((db.family.proposals || []).map(function (p) { return p.status; })) + ':' + (db.family.members || []).length;
    var reads = (db.family.messages || []).filter(function (m) { return m.read_at; }).length;
    sync().then(function () {
      var after = db.family.lastSeq + ':' + JSON.stringify((db.family.proposals || []).map(function (p) { return p.status; })) + ':' + (db.family.members || []).length;
      var reads2 = (db.family.messages || []).filter(function (m) { return m.read_at; }).length;
      if ((before !== after || reads !== reads2) && !document.querySelector('.sheet-bg') && !(document.activeElement && document.activeElement.id === 'ct')) render();
      else if (before !== after && route() !== 'chat') render();
    }).catch(function () {});
  }, 8000);
  if (db.family && db.family.token) sync().then(function () { if (route() !== 'setup') render(); }).catch(function () {});

  view.addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-visit]'))) return setVisit(b.dataset.visit, b.dataset.s);
    if ((b = e.target.closest('[data-memo]'))) return openMemo(b.dataset.memo);
    if ((b = e.target.closest('[data-pay]'))) return openPay(b.dataset.pay);
    if ((b = e.target.closest('[data-entry]'))) { var pe = b.dataset.entry.split('|'); return openPay(pe[0], +pe[1]); }
    if ((b = e.target.closest('[data-day]'))) return openDay(b.dataset.day);
    if ((b = e.target.closest('[data-msg]'))) return openMsg(b.dataset.msg);
    if ((b = e.target.closest('[data-accept]'))) return decide(b.dataset.accept, true);
    if ((b = e.target.closest('[data-decline]'))) return decide(b.dataset.decline, false);
    if ((b = e.target.closest('[data-withdraw]'))) return decide(b.dataset.withdraw, false, true);
    if ((b = e.target.closest('[data-cal]'))) {
      calCursor.m += +b.dataset.cal;
      if (calCursor.m < 1) { calCursor.m = 12; calCursor.y--; }
      if (calCursor.m > 12) { calCursor.m = 1; calCursor.y++; }
      return render();
    }
  });
  // 시트 안 버튼도 같은 동작을 쓰도록 위임
  document.body.addEventListener('click', function (e) {
    if (view.contains(e.target)) return;
    var b;
    if ((b = e.target.closest('.sheet [data-visit]'))) return setVisit(b.dataset.visit, b.dataset.s);
    if ((b = e.target.closest('.sheet [data-memo]'))) return setTimeout(function () { openMemo(b.dataset.memo); });
    if ((b = e.target.closest('.sheet [data-pay]'))) return setTimeout(function () { openPay(b.dataset.pay); });
  });

  render();

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('/sw.js').catch(function () {});
  }

  // 테스트용 노출 (기능에는 영향 없음)
  window.__yaksok = { visitAt: visitAt, allVisits: allVisits, arrears: arrears, monthVisitStats: monthVisitStats, parse: parse, iso: iso, db: function () { return db; } };
})();
