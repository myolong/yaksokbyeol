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
  function visitStartFor(date) {
    var s = db.setup;
    if (!s) return null;
    var first = parse(s.firstVisit);
    var diff = dayDiff(first, date);
    if (diff < 0) return null;
    var k = Math.floor(diff / s.cycle);
    var start = addDays(first, k * s.cycle);
    if (dayDiff(start, date) <= s.lengthDays) return start;
    return null;
  }
  function visitsStartingIn(from, to) {
    var s = db.setup, out = [];
    if (!s) return out;
    var first = parse(s.firstVisit);
    var k = Math.max(0, Math.ceil(dayDiff(first, from) / s.cycle));
    for (var d = addDays(first, k * s.cycle); dayDiff(d, to) >= 0; d = addDays(d, s.cycle)) out.push(d);
    return out;
  }
  function nextVisit(after) {
    var s = db.setup;
    if (!s) return null;
    var first = parse(s.firstVisit);
    if (dayDiff(first, after) < 0) return first;
    var k = Math.floor(dayDiff(first, after) / s.cycle) + 1;
    return addDays(first, k * s.cycle);
  }
  function prevVisit(before) {
    var s = db.setup;
    if (!s) return null;
    var first = parse(s.firstVisit);
    var diff = dayDiff(first, before);
    if (diff <= 0) return null;
    var k = Math.floor((diff - 1) / s.cycle);
    return addDays(first, k * s.cycle);
  }
  function visitText(start) {
    var s = db.setup;
    var end = addDays(start, s.lengthDays);
    var a = fmtMD(start) + '(' + DOW[start.getDay()] + ') ' + s.startTime;
    if (s.lengthDays === 0) return a + ' ~ ' + s.endTime;
    return a + ' ~ ' + fmtMD(end) + '(' + DOW[end.getDay()] + ') ' + s.endTime;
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
  function paidFor(key) { var p = db.payments[key]; return p ? p.amount : 0; }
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
      var r = db.visits[iso(d)];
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
  function visitCard(start, title) {
    var key = iso(start);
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
      '<p class="big">' + esc(visitText(start)) + '</p>' +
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
    var paid = db.payments[key];
    var state;
    if (paid && paid.amount >= db.setup.supportAmount) state = '<span class="tag ok">' + fmtMD(parse(paid.date)) + ' 받음</span>';
    else if (paid) state = '<span class="tag warn">' + won(paid.amount) + ' 일부 받음</span>';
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
    var cur = visitStartFor(t);
    var parts = [];
    parts.push('<div class="head"><div><p class="eyebrow">' + fmtMDW(t) + '</p><h1>오늘, ' + esc(josa(s.childName || '아이', '은', '는')) + '</h1></div>' +
      '<a class="pill" href="#/settings" aria-label="협의서와 설정">설정</a></div>');

    if (cur) parts.push(visitCard(cur, '면접교섭 약속 · 오늘'));
    else {
      var pv = prevVisit(t);
      if (pv && !db.visits[iso(pv)]) parts.push(visitCard(pv, '지난 약속 · 아직 기록 안 됨'));
      var nv = nextVisit(t);
      if (nv) {
        var dd = dayDiff(t, nv);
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
      var vs = visitStartFor(date);
      var cls = ['d'];
      if (date.getDay() === 0) cls.push('sun');
      var mk = '';
      if (vs) {
        cls.push('visit');
        var off = dayDiff(vs, date);
        if (off === 0 || date.getDay() === 0) cls.push('vs');
        if (off === db.setup.lengthDays || date.getDay() === 6) cls.push('ve');
        var r = db.visits[iso(vs)];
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
    var vs = visitStartFor(date);
    var key = ym(date);
    var isPay = hasSupport() && date.getDate() === payDay(date.getFullYear(), date.getMonth() + 1) && dayDiff(parse(db.setup.supportStart + '-01'), date) >= 0;
    var html = '<div class="row"><h2>' + fmtMDW(date) + '</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>';
    if (vs) html += visitCard(vs, '면접교섭 약속');
    if (isPay) {
      var p = db.payments[key];
      html += '<section class="card"><p class="label"><span class="dot g"></span>양육비 날</p><p class="big">' + monthLabel(key) + ' ' + won(db.setup.supportAmount) + '</p>' +
        (p ? '<p class="desc">' + fmtMD(parse(p.date)) + '에 ' + won(p.amount) + ' 받음</p>' : '') +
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
  function renderMoney() {
    if (!hasSupport()) {
      view.innerHTML = '<div><p class="eyebrow">양육비 기록</p><h1>양육비</h1></div>' +
        '<section class="card"><p class="desc">협의서에 양육비 금액과 날짜를 넣으면 매달 입금 여부를 기록할 수 있어요.</p>' +
        '<a class="btn primary" href="#/settings">협의서 내용 넣기</a></section>' + reportCard();
      return;
    }
    var t = today();
    var owed = monthsOwed(t);
    var yr = t.getFullYear();
    var yrOwed = owed.filter(function (k) { return k.indexOf(yr + '-') === 0; });
    var promised = yrOwed.length * db.setup.supportAmount;
    var got = yrOwed.reduce(function (a, k) { return a + Math.min(paidFor(k), db.setup.supportAmount); }, 0);
    var ar = arrears(t);
    var items = owed.slice().reverse().slice(0, 24).map(function (k) {
      var p = db.payments[k], due = dueDate(k), tag;
      if (p && p.amount >= db.setup.supportAmount) {
        var late = dayDiff(due, parse(p.date));
        tag = '<span class="tag ok">' + won(p.amount) + ' 받음</span>';
        var sub = fmtMD(parse(p.date)) + ' 입금' + (late > 0 ? ' (' + late + '일 늦음)' : '');
      } else if (p) {
        tag = '<span class="tag warn">' + won(p.amount) + ' 일부</span>';
        sub = fmtMD(parse(p.date)) + ' 입금 · ' + won(db.setup.supportAmount - p.amount) + ' 부족';
      } else {
        tag = '<span class="tag bad">못 받음</span>';
        sub = '입금 기록 없음 · ' + fmtMD(due) + ' 예정이었음';
      }
      return '<button class="item" data-pay="' + k + '">' +
        '<span><span style="display:block;font-size:15px;font-weight:500">' + ymParse(k).y + '년 ' + monthLabel(k) + '</span><span class="small">' + sub + '</span></span>' + tag + '</button>';
    }).join('');
    view.innerHTML =
      '<div><p class="eyebrow">양육비 기록</p><h1>' + yr + '년 양육비</h1></div>' +
      '<section class="card dark"><div class="grid2">' +
      '<div class="stat"><p class="k">약속 금액 (날짜 지난 달)</p><p class="v">' + won(promised) + '</p></div>' +
      '<div class="stat"><p class="k">받은 금액</p><p class="v">' + won(got) + '</p></div></div>' +
      '<div class="row" style="border-top:1px solid rgba(255,255,255,.25);padding-top:10px;font-size:14px"><span>밀린 금액 (전체)</span><b>' + won(ar.total) + '</b></div></section>' +
      '<button class="btn primary" data-pay="' + ym(t) + '">이번 달 입금 기록하기</button>' +
      (items ? '<div class="list">' + items + '</div>' : '<p class="desc">아직 납부일이 지난 달이 없어요.</p>') +
      reportCard();
  }
  function reportCard() {
    return '<section class="card soft"><h2>기록 리포트 PDF</h2>' +
      '<p class="desc">입금·면접교섭 기록을 날짜순으로 정리해 드려요. 준비 중이에요.</p>' +
      '<p class="small">리포트를 증거로 쓸 수 있는지는 법원이 판단해요.</p></section>';
  }

  function openPay(key) {
    var p = db.payments[key] || {};
    var due = dueDate(key);
    var t = today();
    var defDate = p.date || iso(dayDiff(due, t) >= 0 ? t : due);
    sheet('<div class="row"><h2>' + ymParse(key).y + '년 ' + monthLabel(key) + ' 입금 기록</h2><button class="btn" data-close style="min-height:44px">닫기</button></div>' +
      '<form id="payf" class="card" style="gap:14px">' +
      '<div class="field"><label for="pd">입금된 날짜</label><input id="pd" type="date" required value="' + defDate + '"></div>' +
      '<div class="field"><label for="pa">입금된 금액(원)</label><input id="pa" type="number" inputmode="numeric" min="0" step="1" required value="' + (p.amount != null ? p.amount : db.setup.supportAmount) + '"></div>' +
      '<div class="field"><label for="pm">메모 (선택)</label><input id="pm" maxlength="200" value="' + esc(p.memo || '') + '" placeholder="예: 두 번에 나눠 입금"></div>' +
      '<button class="btn primary" type="submit">저장</button>' +
      (db.payments[key] ? '<button class="btn danger" type="button" id="pdel">이 기록 지우기</button>' : '') +
      '</form>', function (el, close) {
        el.querySelector('#payf').addEventListener('submit', function (e) {
          e.preventDefault();
          var amt = Math.max(0, Math.round(+el.querySelector('#pa').value || 0));
          db.payments[key] = { date: el.querySelector('#pd').value, amount: amt, memo: el.querySelector('#pm').value.trim(), at: new Date().toISOString() };
          save(); close(); render(); toast('입금 기록을 남겼어요');
        });
        var del = el.querySelector('#pdel');
        if (del) del.addEventListener('click', function () { delete db.payments[key]; save(); close(); render(); toast('기록을 지웠어요'); });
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

  // ---------- 대화(유료 안내) ----------
  function renderChat() {
    view.innerHTML =
      '<div><p class="eyebrow">함께 쓰기 (유료)</p><h1>고칠 수 없는 대화</h1></div>' +
      '<ul class="plain">' +
      '<li>보낸 시각과 읽은 시각이 남고, 수정·삭제가 안 돼요</li>' +
      '<li>일정 변경은 한쪽이 제안하고 상대가 수락해야 확정돼요</li>' +
      '<li>보내기 전에 날 선 표현이 있으면 알려 드려요. 내용은 직접 고치세요</li>' +
      '<li>학원비·병원비 영수증을 약속한 비율로 나눠 요청해요</li></ul>' +
      '<section class="card soft"><h2>상대 부모를 초대하면 시작돼요</h2>' +
      '<p class="desc">부모 1인 월 6,900원 또는 연 59,000원. 상대가 초대를 수락하기 전에는 상대 정보를 서버에 저장하지 않아요.</p>' +
      '<button class="btn primary" data-soon>초대 링크 만들기</button></section>';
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
      save();
      toast(isFirst ? '약속 달력을 만들었어요' : '저장했어요');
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
  var ROUTES = { today: renderToday, calendar: renderCalendar, money: renderMoney, chat: renderChat, kid: renderKid, settings: renderSettings, setup: renderSetup };
  function route() {
    var r = (location.hash.replace(/^#\/?/, '') || 'today').split('?')[0];
    if (!db.setup && r !== 'setup') r = 'setup';
    if (!ROUTES[r]) r = 'today';
    return r;
  }
  var lastRoute = null;
  function render() {
    var r = route();
    tabs.classList.toggle('hidden', r === 'setup');
    Array.prototype.forEach.call(tabs.querySelectorAll('a'), function (a) {
      if (a.dataset.tab === r) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    ROUTES[r]();
    if (r !== lastRoute) { window.scrollTo(0, 0); view.focus({ preventScroll: true }); lastRoute = r; }
  }
  window.addEventListener('hashchange', render);

  view.addEventListener('click', function (e) {
    var b;
    if ((b = e.target.closest('[data-visit]'))) return setVisit(b.dataset.visit, b.dataset.s);
    if ((b = e.target.closest('[data-memo]'))) return openMemo(b.dataset.memo);
    if ((b = e.target.closest('[data-pay]'))) return openPay(b.dataset.pay);
    if ((b = e.target.closest('[data-day]'))) return openDay(b.dataset.day);
    if ((b = e.target.closest('[data-soon]'))) return toast('함께 쓰기는 준비 중이에요');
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
  window.__yaksok = { visitStartFor: visitStartFor, arrears: arrears, monthVisitStats: monthVisitStats, parse: parse, iso: iso, db: function () { return db; } };
})();
