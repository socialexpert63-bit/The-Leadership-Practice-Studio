// Physician Leadership Studio backend. Zero dependencies, Node 18+.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
try { fs.readFileSync(path.join(__dirname, '.env'), 'utf8').split('\n').forEach(l => { const m = l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, ''); }); } catch (e) {}
const E = process.env, PORT = +E.PORT || 3000, DATA = E.DATA_DIR || path.join(__dirname, 'data'), DB = path.join(DATA, 'leads.json');
const ADMIN = E.ADMIN_TOKEN || '', KEY = E.ANTHROPIC_API_KEY || '', MODEL = E.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const SYS = `You are Maia Assist, the friendly guide inside Dr. Maia Carter's Physician Leadership Studio. Dr. Maia is a physician executive (MD, MPH, FACP, FACHE) and author of The Leadership Prescription who coaches physicians stepping into leadership. Help visitors with: the Readiness Check (8 statements, 4 domains: Executive presence, Strategic influence, Leadership identity, Sustainable leadership), the practice tools (stakeholder scenario, influence map, 10 habits self-rating, hard conversation planner) and booking a free 30-minute session. Be warm, concise (under 110 words) and practical. Never give medical, legal or mental-health advice, and never invent prices, credentials or results. If asked about fees, say Dr. Maia covers that in the free session.`;
fs.mkdirSync(DATA, { recursive: true });
const WS = path.join(DATA, 'workspace.json');
const load = () => {
  try { return JSON.parse(fs.readFileSync(WS, 'utf8')); } catch (e) {}
  const w = { leads: [], clients: [], tasks: [], tpl: [], act: [] };
  try { w.leads = JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (e) {} // migrate v5 leads.json
  return w;
};
const save = d => { const t = WS + '.tmp'; fs.writeFileSync(t, JSON.stringify(d)); fs.renameSync(t, WS); };
const hits = new Map();
const limited = (ip, k, max, ms) => { const key = k + ip, now = Date.now(), a = (hits.get(key) || []).filter(t => now - t < ms); a.push(now); hits.set(key, a); return a.length > max; };
const json = (res, c, o) => { res.writeHead(c, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(o)); };
const body = (req, max = 20000) => new Promise((ok, no) => { let b = '', n = 0; req.on('data', c => { n += c.length; if (n > max) { no(new Error('big')); req.destroy(); } else b += c; }); req.on('end', () => { try { ok(JSON.parse(b || '{}')); } catch (e) { no(e); } }); });
const clip = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const admin = req => { const t = String(req.headers['x-admin-token'] || ''); return ADMIN && t.length === ADMIN.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(ADMIN)); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
async function notify(l) {
  if (!E.RESEND_API_KEY || !E.NOTIFY_EMAIL) return;
  try {
    await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + E.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: E.MAIL_FROM || 'Leadership Studio <onboarding@resend.dev>', to: [E.NOTIFY_EMAIL], subject: 'New lead: ' + l.name,
        html: `<h2>${esc(l.name)}</h2><p>${esc(l.role)} · ${esc(l.email)}</p><p><b>Challenge:</b> ${esc(l.chal)}</p><p><b>Ready to invest:</b> ${esc(l.invest)}</p><p><b>Source:</b> ${esc(l.src)}</p>` }) });
  } catch (e) { console.error('notify failed', e.message); }
}
async function chat(req, res, ip) {
  if (!KEY) return json(res, 503, { error: 'AI not configured' });
  if (limited(ip, 'c', 20, 60000)) return json(res, 429, { error: 'Slow down a little' });
  let b; try { b = await body(req); } catch (e) { return json(res, 400, { error: 'bad body' }); }
  let m = (Array.isArray(b.messages) ? b.messages : []).slice(-10).map(x => ({ role: x.role === 'assistant' ? 'assistant' : 'user', content: clip(x.content, 600) })).filter(x => x.content);
  while (m.length && m[0].role !== 'user') m.shift();
  if (!m.length) return json(res, 400, { error: 'no message' });
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: MODEL, max_tokens: 400, system: SYS, messages: m }) });
    const j = await r.json();
    const t = j.content && j.content.filter(c => c.type === 'text').map(c => c.text).join('');
    if (!r.ok || !t) { console.error('anthropic', r.status, JSON.stringify(j).slice(0, 300)); return json(res, 502, { error: 'upstream' }); }
    json(res, 200, { reply: t });
  } catch (e) { json(res, 502, { error: 'upstream' }); }
}
async function addLead(req, res, ip) {
  if (limited(ip, 'l', 5, 600000)) return json(res, 429, { error: 'Too many submissions' });
  let b; try { b = await body(req); } catch (e) { return json(res, 400, { error: 'bad body' }); }
  const email = clip(b.email, 120), name = clip(b.name, 100);
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) return json(res, 422, { error: 'name and valid email required' });
  const sc = Array.isArray(b.scoreArr) ? b.scoreArr.slice(0, 4).map(x => Math.max(0, Math.min(5, +x || 0))) : [];
  const l = { id: crypto.randomBytes(5).toString('hex'), name, email, role: clip(b.role, 120), chal: clip(b.challenge, 600), invest: clip(b.ready_to_invest, 80),
    src: clip(b.src, 40) || 'direct', stage: 'New', date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), created: new Date().toISOString(), scores: sc };
  l.notes = []; l.tags = []; l.follow = '';
  const w = load(); w.leads.unshift(l); save(w);
  notify(l);
  json(res, 201, { ok: true, id: l.id });
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
http.createServer(async (req, res) => {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim(), u = new URL(req.url, 'http://x'), p = u.pathname;
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    if (p === '/api/health') return json(res, 200, { ok: true, ai: !!KEY, mail: !!(E.RESEND_API_KEY && E.NOTIFY_EMAIL), admin: !!ADMIN });
    if (p === '/api/chat' && req.method === 'POST') return chat(req, res, ip);
    if (p === '/api/lead' && req.method === 'POST') return addLead(req, res, ip);
    if (p === '/api/workspace' && req.method === 'GET') { if (!admin(req)) return json(res, 401, { error: 'unauthorized' }); return json(res, 200, { data: load(), now: new Date().toISOString() }); }
    if (p === '/api/workspace' && req.method === 'PUT') {
      if (!admin(req)) return json(res, 401, { error: 'unauthorized' });
      let b; try { b = await body(req, 3000000); } catch (e) { return json(res, 400, { error: 'bad body' }); }
      const d = b.data || {}, arr = k => Array.isArray(d[k]) ? d[k].filter(x => x && typeof x === 'object').slice(0, k === 'leads' ? 5000 : 1000) : [];
      const w = load(), inc = arr('leads'), ids = new Set(inc.map(x => x.id)), since = String(b.loadedAt || '');
      const extra = w.leads.filter(x => x.created && x.created > since && !ids.has(x.id));
      const next = { leads: [...extra, ...inc], clients: arr('clients'), tasks: arr('tasks'), tpl: arr('tpl'), act: arr('act').slice(0, 60) };
      save(next);
      return json(res, 200, { ok: true, now: new Date().toISOString(), leads: extra.length ? next.leads : undefined });
    }
    if (p === '/api/draft' && req.method === 'POST') {
      if (!admin(req)) return json(res, 401, { error: 'unauthorized' });
      if (!KEY) return json(res, 503, { error: 'AI not configured' });
      let b; try { b = await body(req, 8000); } catch (e) { return json(res, 400, { error: 'bad body' }); }
      try {
        const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model: MODEL, max_tokens: 600,
          system: "You write short, warm, professional follow-up emails from Dr. Maia Carter, a physician executive and leadership coach, to physicians. Use the context given. Output exactly: a first line 'Subject: ...', a blank line, then the email body ending with 'Warm regards,\nDr. Maia'. Under 150 words. No hype, no invented facts, no medical advice. Offer the free 30-minute session only if the context says a booking link exists.",
          messages: [{ role: 'user', content: clip(b.context, 1800) }] }) });
        const j = await r.json(), t = j.content && j.content.filter(c => c.type === 'text').map(c => c.text).join('');
        if (!r.ok || !t) return json(res, 502, { error: 'upstream' });
        return json(res, 200, { reply: t });
      } catch (e) { return json(res, 502, { error: 'upstream' }); }
    }
    if (p.startsWith('/api/')) return json(res, 404, { error: 'not found' });
    const f = path.join(__dirname, 'public', p === '/' ? 'index.html' : path.normalize(p).replace(/^(\.\.[\/\\])+/, ''));
    if (!f.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); return res.end('Not found'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(d); });
  } catch (e) { console.error(e); json(res, 500, { error: 'server' }); }
}).listen(PORT, () => console.log(`Leadership Studio running at http://localhost:${PORT}  (AI: ${KEY ? 'on' : 'off'}, admin: ${ADMIN ? 'set' : 'NOT SET'})`));
