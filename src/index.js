// 약속별 서버: 함께 쓰기(초대, 고칠 수 없는 대화, 일정 변경 제안)만 다룬다.
// 혼자 쓰는 기록은 서버로 오지 않는다. 가족(두 부모) 하나당 Durable Object 하나.
import { DurableObject } from 'cloudflare:workers';

const MAX_BODY = 2000;
const INVITE_DAYS = 7;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}
function err(msg, status = 400) { return json({ error: msg }, status); }
function randHex(bytes) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function randCode() {
  // 헷갈리는 글자(0,O,1,I,L) 뺀 8자리
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return [...a].map((b) => abc[b % abc.length]).join('');
}
async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const LABELS = ['엄마', '아빠'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try {
      // POST /api/families  → 새 가족 만들기
      if (url.pathname === '/api/families' && req.method === 'POST') {
        const fid = randHex(16);
        const stub = env.FAMILY.get(env.FAMILY.idFromName(fid));
        const res = await stub.fetch('https://do/create', { method: 'POST', body: await req.text() });
        const data = await res.json();
        if (!res.ok) return json(data, res.status);
        return json({ familyId: fid, ...data });
      }
      // /api/families/:fid/<action>
      const m = url.pathname.match(/^\/api\/families\/([0-9a-f]{32})\/([a-z]+)(?:\/(\d+))?$/);
      if (!m) return err('not found', 404);
      const stub = env.FAMILY.get(env.FAMILY.idFromName(m[1]));
      const inner = new URL('https://do/' + m[2] + (m[3] ? '/' + m[3] : '') + url.search);
      return stub.fetch(inner, {
        method: req.method,
        headers: { authorization: req.headers.get('authorization') || '' },
        body: req.method === 'GET' ? undefined : await req.text()
      });
    } catch (e) {
      return err('server error', 500);
    }
  }
};

export class Family extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS members (id INTEGER PRIMARY KEY, label TEXT, token_hash TEXT UNIQUE, joined_at TEXT, left_at TEXT);
      CREATE TABLE IF NOT EXISTS invites (code_hash TEXT PRIMARY KEY, by_member INTEGER, expires_at TEXT, used_at TEXT);
      CREATE TABLE IF NOT EXISTS messages (seq INTEGER PRIMARY KEY, sender INTEGER, kind TEXT, body TEXT, sent_at TEXT, prev_hash TEXT, hash TEXT, read_at TEXT);
      CREATE TABLE IF NOT EXISTS proposals (id INTEGER PRIMARY KEY, by_member INTEGER, payload TEXT, status TEXT, created_seq INTEGER, decided_at TEXT, decided_seq INTEGER);
    `);
  }

  meta(k) { const r = this.sql.exec('SELECT v FROM meta WHERE k=?', k).toArray()[0]; return r ? r.v : null; }
  setMeta(k, v) { this.sql.exec('INSERT OR REPLACE INTO meta (k,v) VALUES (?,?)', k, v); }

  async auth(req) {
    const h = req.headers.get('authorization') || '';
    const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
    if (!/^[0-9a-f]{64}$/.test(tok)) return null;
    const th = await sha256(tok);
    return this.sql.exec('SELECT * FROM members WHERE token_hash=? AND left_at IS NULL', th).toArray()[0] || null;
  }

  async newMember(label) {
    const token = randHex(32);
    const now = new Date().toISOString();
    this.sql.exec('INSERT INTO members (label, token_hash, joined_at) VALUES (?,?,?)', label, await sha256(token), now);
    const id = this.sql.exec('SELECT last_insert_rowid() AS id').one().id;
    return { id, token };
  }

  async newInvite(by) {
    const code = randCode();
    const exp = new Date(Date.now() + INVITE_DAYS * 86400000).toISOString();
    this.sql.exec('INSERT INTO invites (code_hash, by_member, expires_at) VALUES (?,?,?)', await sha256(code), by, exp);
    return { code, expiresAt: exp };
  }

  // 메시지는 추가만 한다. 각 메시지의 hash = sha256(앞 hash|seq|보낸이|종류|시각|내용)
  async append(sender, kind, body) {
    const last = this.sql.exec('SELECT seq, hash FROM messages ORDER BY seq DESC LIMIT 1').toArray()[0];
    const seq = last ? last.seq + 1 : 1;
    const prev = last ? last.hash : 'genesis';
    const at = new Date().toISOString();
    const hash = await sha256([prev, seq, sender, kind, at, body].join('|'));
    this.sql.exec('INSERT INTO messages (seq, sender, kind, body, sent_at, prev_hash, hash) VALUES (?,?,?,?,?,?,?)', seq, sender, kind, body, at, prev, hash);
    return seq;
  }

  activeMembers() { return this.sql.exec('SELECT id, label, joined_at FROM members WHERE left_at IS NULL ORDER BY id').toArray(); }

  async fetch(req) {
    const url = new URL(req.url);
    const parts = url.pathname.split('/').filter(Boolean);
    const action = parts[0];
    const body = req.method === 'POST' ? await req.json().catch(() => ({})) : {};

    if (action === 'create' && req.method === 'POST') {
      if (this.meta('created_at')) return err('exists', 409);
      const label = LABELS.includes(body.label) ? body.label : '엄마';
      this.setMeta('created_at', new Date().toISOString());
      this.setMeta('schedule', JSON.stringify(cleanSchedule(body.schedule)));
      const me = await this.newMember(label);
      const inv = await this.newInvite(me.id);
      return json({ token: me.token, memberId: me.id, invite: inv });
    }
    if (!this.meta('created_at')) return err('not found', 404);

    if (action === 'peek' && req.method === 'GET') {
      // 초대 화면용: 초대한 사람의 호칭과 아이 이름만
      const code = url.searchParams.get('code') || '';
      const inv = this.sql.exec('SELECT * FROM invites WHERE code_hash=?', await sha256(code)).toArray()[0];
      if (!inv || inv.used_at || inv.expires_at < new Date().toISOString()) return err('invite invalid', 410);
      const by = this.sql.exec('SELECT label FROM members WHERE id=?', inv.by_member).toArray()[0];
      const sch = JSON.parse(this.meta('schedule') || '{}');
      return json({ inviter: by ? by.label : '', childName: sch.childName || '' });
    }

    if (action === 'join' && req.method === 'POST') {
      const inv = this.sql.exec('SELECT * FROM invites WHERE code_hash=?', await sha256(String(body.code || ''))).toArray()[0];
      if (!inv || inv.used_at || inv.expires_at < new Date().toISOString()) return err('invite invalid', 410);
      const act = this.activeMembers();
      if (act.length >= 2) return err('family full', 409);
      const taken = act.map((m) => m.label);
      const label = LABELS.find((l) => !taken.includes(l)) || '엄마';
      const me = await this.newMember(label);
      this.sql.exec('UPDATE invites SET used_at=? WHERE code_hash=?', new Date().toISOString(), inv.code_hash);
      await this.append(0, 'system', label + '가 초대를 수락했어요');
      return json({ token: me.token, memberId: me.id, label, schedule: JSON.parse(this.meta('schedule') || '{}') });
    }

    const me = await this.auth(req);
    if (!me) return err('unauthorized', 401);

    if (action === 'state' && req.method === 'GET') {
      const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
      const now = new Date().toISOString();
      this.sql.exec('UPDATE messages SET read_at=? WHERE read_at IS NULL AND sender<>? AND sender<>0', now, me.id);
      const msgs = this.sql.exec('SELECT seq, sender, kind, body, sent_at, prev_hash, hash, read_at FROM messages WHERE seq>? ORDER BY seq', since).toArray();
      // 읽음 표시가 바뀐 내 메시지도 알려 주려고 최근 200개의 읽음 시각을 같이 보낸다
      const reads = this.sql.exec('SELECT seq, read_at FROM messages WHERE sender=? AND read_at IS NOT NULL ORDER BY seq DESC LIMIT 200', me.id).toArray();
      const proposals = this.sql.exec('SELECT * FROM proposals ORDER BY id').toArray().map((p) => ({ ...p, payload: JSON.parse(p.payload) }));
      return json({
        me: { id: me.id, label: me.label },
        members: this.activeMembers(),
        schedule: JSON.parse(this.meta('schedule') || '{}'),
        messages: msgs, reads, proposals
      });
    }

    if (action === 'messages' && req.method === 'POST') {
      const text = String(body.text || '').trim();
      if (!text) return err('empty');
      if (text.length > MAX_BODY) return err('too long');
      if (this.activeMembers().length < 2) return err('not joined yet', 409);
      const seq = await this.append(me.id, 'text', text);
      return json({ seq });
    }

    if (action === 'invite' && req.method === 'POST') {
      if (this.activeMembers().length >= 2) return err('family full', 409);
      return json(await this.newInvite(me.id));
    }

    if (action === 'proposals' && req.method === 'POST' && !parts[1]) {
      if (this.activeMembers().length < 2) return err('not joined yet', 409);
      const p = cleanProposal(body);
      if (!p) return err('bad proposal');
      const seq = await this.append(me.id, 'proposal', JSON.stringify(p));
      this.sql.exec('INSERT INTO proposals (by_member, payload, status, created_seq) VALUES (?,?,?,?)', me.id, JSON.stringify(p), 'pending', seq);
      return json({ seq });
    }

    if (action === 'proposals' && req.method === 'POST' && parts[1]) {
      const p = this.sql.exec('SELECT * FROM proposals WHERE id=?', +parts[1]).toArray()[0];
      if (!p) return err('not found', 404);
      if (p.status !== 'pending') return err('already decided', 409);
      const accept = !!body.accept;
      if (p.by_member === me.id && accept) return err('cannot accept own', 403);
      const status = p.by_member === me.id ? 'withdrawn' : accept ? 'accepted' : 'declined';
      const seq = await this.append(me.id, 'decision', JSON.stringify({ proposal: p.id, status }));
      this.sql.exec('UPDATE proposals SET status=?, decided_at=?, decided_seq=? WHERE id=?', status, new Date().toISOString(), seq, p.id);
      return json({ status });
    }

    if (action === 'schedule' && req.method === 'POST') {
      // 기본 약속(협의서)을 바꾸는 건 상대가 아직 없을 때만 허용. 함께 쓰는 중엔 변경 제안으로.
      if (this.activeMembers().length >= 2) return err('use proposals', 409);
      this.setMeta('schedule', JSON.stringify(cleanSchedule(body.schedule)));
      return json({ ok: true });
    }

    if (action === 'verify' && req.method === 'GET') {
      const rows = this.sql.exec('SELECT * FROM messages ORDER BY seq').toArray();
      let prev = 'genesis';
      for (const r of rows) {
        const h = await sha256([prev, r.seq, r.sender, r.kind, r.sent_at, r.body].join('|'));
        if (r.prev_hash !== prev || r.hash !== h) return json({ ok: false, brokenAt: r.seq });
        prev = r.hash;
      }
      return json({ ok: true, count: rows.length, last: prev });
    }

    if (action === 'leave' && req.method === 'POST') {
      this.sql.exec('UPDATE members SET left_at=? WHERE id=?', new Date().toISOString(), me.id);
      await this.append(0, 'system', me.label + '가 함께 쓰기를 그만뒀어요');
      if (this.activeMembers().length === 0) await this.ctx.storage.deleteAll();
      return json({ ok: true });
    }

    return err('not found', 404);
  }
}

function str(v, n) { return String(v == null ? '' : v).slice(0, n); }
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;
function cleanSchedule(s) {
  s = s || {};
  return {
    childName: str(s.childName, 20),
    otherLabel: LABELS.includes(s.otherLabel) ? s.otherLabel : '아빠',
    cycle: [7, 14, 28].includes(+s.cycle) ? +s.cycle : 14,
    firstVisit: DATE.test(s.firstVisit) ? s.firstVisit : '',
    startTime: TIME.test(s.startTime) ? s.startTime : '18:00',
    endTime: TIME.test(s.endTime) ? s.endTime : '19:00',
    lengthDays: Math.max(0, Math.min(6, +s.lengthDays || 0)),
    place: str(s.place, 40)
  };
}
function cleanProposal(b) {
  if (!DATE.test(b.key)) return null;
  const p = { key: b.key, cancel: !!b.cancel, note: str(b.note, 300) };
  if (!p.cancel) {
    if (!DATE.test(b.date) || !TIME.test(b.startTime) || !TIME.test(b.endTime)) return null;
    p.date = b.date; p.startTime = b.startTime; p.endTime = b.endTime;
  }
  return p;
}
