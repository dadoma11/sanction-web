const express  = require('express');
const session  = require('express-session');
const bcrypt   = require('bcryptjs');
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const { createClient } = require('@libsql/client');

const app    = express();
const PORT   = process.env.PORT || 3000;
const DATA   = process.env.DATA_DIR || path.join(__dirname, 'data');
const EV_DIR = path.join(DATA, 'evidence');
const AV_DIR = path.join(DATA, 'avatars');

[EV_DIR, AV_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ── DB central (usuarios) ─────────────────────────────────────────────────────
// En producción usa TURSO_MAIN_URL + TURSO_MAIN_TOKEN, en local usa archivo SQLite
const mainDb = createClient(
  process.env.TURSO_MAIN_URL
    ? { url: process.env.TURSO_MAIN_URL, authToken: process.env.TURSO_MAIN_TOKEN }
    : { url: `file:${path.join(DATA, 'main.db')}` }
);

async function initMainDb() {
  await mainDb.execute(`CREATE TABLE IF NOT EXISTS users (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    username          TEXT UNIQUE NOT NULL,
    password          TEXT NOT NULL,
    color             TEXT NOT NULL DEFAULT '#6366f1',
    avatar            TEXT,
    security_question TEXT,
    security_answer   TEXT,
    created           TEXT NOT NULL
  )`);
  for (const col of ['security_question', 'security_answer', 'avatar']) {
    try { await mainDb.execute(`ALTER TABLE users ADD COLUMN ${col} TEXT`); } catch {}
  }
}

// ── DB por usuario ────────────────────────────────────────────────────────────
// Cada usuario tiene su propia DB en Turso (TURSO_TOKEN compartido) o archivo local
function getUserDb(userId) {
  if (process.env.TURSO_ORG) {
    // En producción: una DB por usuario en Turso
    return createClient({
      url: `libsql://${process.env.TURSO_ORG}-user-${userId}.turso.io`,
      authToken: process.env.TURSO_USER_TOKEN
    });
  }
  // En local: archivo SQLite por usuario
  if (!fs.existsSync(path.join(DATA, 'users'))) fs.mkdirSync(path.join(DATA, 'users'), { recursive: true });
  return createClient({ url: `file:${path.join(DATA, 'users', `${userId}.db`)}` });
}

async function initUserDb(db) {
  await db.executeMultiple(`
    CREATE TABLE IF NOT EXISTS sanctions (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      date    TEXT NOT NULL,
      note    TEXT,
      created TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS evidence (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sanction_id INTEGER NOT NULL,
      filename    TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tickets (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      date    TEXT NOT NULL,
      created TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS goals (
      type TEXT PRIMARY KEY,
      goal INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS history (
      id       INTEGER PRIMARY KEY AUTOINCREMENT,
      action   TEXT NOT NULL,
      type     TEXT NOT NULL,
      date     TEXT NOT NULL,
      note     TEXT,
      evidence TEXT,
      ts       TEXT NOT NULL
    )
  `);
}

// ── Multer ────────────────────────────────────────────────────────────────────
const upload = multer({
  storage: multer.diskStorage({
    destination: EV_DIR,
    filename: (_, f, cb) => cb(null, `${Date.now()}_${f.originalname.replace(/[^a-z0-9.]/gi,'_')}`)
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, f.mimetype.startsWith('image/'))
});

const uploadAvatar = multer({
  storage: multer.diskStorage({
    destination: AV_DIR,
    filename: (_, f, cb) => cb(null, `${Date.now()}_${f.originalname.replace(/[^a-z0-9.]/gi,'_')}`)
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, f.mimetype.startsWith('image/'))
});

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || 'sanction-web-secret-2024',
  resave: false, saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/evidence', (req, res, next) => {
  if (!req.session.userId) return res.status(401).end();
  next();
}, express.static(EV_DIR));
app.use('/avatars', express.static(AV_DIR));

const auth = (req, res, next) => req.session.userId ? next() : res.status(401).json({ error: 'No autenticado' });

// ── Auth ──────────────────────────────────────────────────────────────────────
app.post('/api/register', uploadAvatar.single('avatar'), async (req, res) => {
  const { username, password, color, security_question, security_answer } = req.body;
  if (!username?.trim() || !password) return res.status(400).json({ error: 'Faltan datos' });
  if (!security_question?.trim() || !security_answer?.trim()) return res.status(400).json({ error: 'Pregunta y respuesta de seguridad requeridas' });
  const avatar = req.file ? req.file.filename : null;
  try {
    const r = await mainDb.execute({
      sql: 'INSERT INTO users (username, password, color, avatar, security_question, security_answer, created) VALUES (?,?,?,?,?,?,?)',
      args: [username.trim(), bcrypt.hashSync(password, 10), color || '#6366f1', avatar, security_question.trim(), security_answer.trim().toLowerCase(), new Date().toISOString()]
    });
    const id = Number(r.lastInsertRowid);
    const udb = getUserDb(id);
    await initUserDb(udb);
    req.session.userId = id; req.session.username = username.trim();
    req.session.color = color || '#6366f1'; req.session.avatar = avatar;
    res.json({ ok: true, username: username.trim(), color: color || '#6366f1', avatar });
  } catch (e) {
    if (avatar) try { fs.unlinkSync(path.join(AV_DIR, avatar)); } catch {}
    if (e.message?.includes('UNIQUE')) return res.status(409).json({ error: 'Usuario ya existe' });
    console.error(e);
    res.status(500).json({ error: 'Error interno' });
  }
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const r = await mainDb.execute({ sql: 'SELECT * FROM users WHERE LOWER(username)=LOWER(?)', args: [username || ''] });
  const user = r.rows[0];
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: 'Credenciales incorrectas' });
  req.session.userId = Number(user.id); req.session.username = user.username;
  req.session.color = user.color; req.session.avatar = user.avatar;
  res.json({ ok: true, username: user.username, color: user.color, avatar: user.avatar });
});

app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ ok: true }); });

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ logged: false });
  res.json({ logged: true, username: req.session.username, color: req.session.color, avatar: req.session.avatar });
});

app.get('/api/users', auth, async (req, res) => {
  const r = await mainDb.execute('SELECT id, username, color, avatar, created FROM users');
  res.json(r.rows);
});

// ── Recuperar contraseña ──────────────────────────────────────────────────────
app.post('/api/get-security-question', async (req, res) => {
  const r = await mainDb.execute({ sql: 'SELECT security_question FROM users WHERE LOWER(username)=LOWER(?)', args: [req.body.username || ''] });
  if (!r.rows[0]) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json({ question: r.rows[0].security_question });
});

app.post('/api/reset-password', async (req, res) => {
  const { username, security_answer, new_password } = req.body;
  if (!new_password) return res.status(400).json({ error: 'Nueva contraseña requerida' });
  const r = await mainDb.execute({ sql: 'SELECT * FROM users WHERE LOWER(username)=LOWER(?)', args: [username || ''] });
  const user = r.rows[0];
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (user.security_answer !== security_answer?.trim().toLowerCase()) return res.status(401).json({ error: 'Respuesta incorrecta' });
  await mainDb.execute({ sql: 'UPDATE users SET password=? WHERE id=?', args: [bcrypt.hashSync(new_password, 10), user.id] });
  res.json({ ok: true });
});

// ── Borrar cuenta propia ──────────────────────────────────────────────────────
app.delete('/api/users/me', auth, async (req, res) => {
  const uid = req.session.userId;
  const r = await mainDb.execute({ sql: 'SELECT avatar FROM users WHERE id=?', args: [uid] });
  const user = r.rows[0];
  if (user?.avatar) try { fs.unlinkSync(path.join(AV_DIR, user.avatar)); } catch {}
  const udb = getUserDb(uid);
  const evs = await udb.execute('SELECT filename FROM evidence');
  evs.rows.forEach(e => { try { fs.unlinkSync(path.join(EV_DIR, e.filename)); } catch {} });
  await mainDb.execute({ sql: 'DELETE FROM users WHERE id=?', args: [uid] });
  req.session.destroy();
  res.json({ ok: true });
});

// ── Sanciones ─────────────────────────────────────────────────────────────────
app.get('/api/sanctions', auth, async (req, res) => {
  const db = getUserDb(req.session.userId);
  const sr = await db.execute('SELECT * FROM sanctions ORDER BY date DESC, id DESC');
  const sanctions = sr.rows;
  for (const s of sanctions) {
    const er = await db.execute({ sql: 'SELECT id, filename FROM evidence WHERE sanction_id=?', args: [s.id] });
    s.evidence = er.rows;
  }
  res.json(sanctions);
});

app.post('/api/sanctions', auth, upload.array('evidence', 20), async (req, res) => {
  const db   = getUserDb(req.session.userId);
  const date = req.body.date || new Date().toISOString().slice(0,10);
  const ts   = new Date().toISOString();
  const r    = await db.execute({ sql: 'INSERT INTO sanctions (date, note, created) VALUES (?,?,?)', args: [date, req.body.note || null, ts] });
  const sid  = Number(r.lastInsertRowid);
  const filenames = [];
  if (req.files?.length) {
    for (const f of req.files) {
      await db.execute({ sql: 'INSERT INTO evidence (sanction_id, filename) VALUES (?,?)', args: [sid, f.filename] });
      filenames.push(f.filename);
    }
  }
  await db.execute({ sql: 'INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)', args: ['add', 'sanction', date, req.body.note || null, filenames.length ? JSON.stringify(filenames) : null, ts] });
  res.json({ ok: true, id: sid });
});

app.delete('/api/sanctions/:id', auth, async (req, res) => {
  const db  = getUserDb(req.session.userId);
  const sid = parseInt(req.params.id);
  const sr  = await db.execute({ sql: 'SELECT * FROM sanctions WHERE id=?', args: [sid] });
  const san = sr.rows[0];
  if (!san) return res.status(403).json({ error: 'Sin permiso' });
  const evr = await db.execute({ sql: 'SELECT filename FROM evidence WHERE sanction_id=?', args: [sid] });
  evr.rows.forEach(e => { try { fs.unlinkSync(path.join(EV_DIR, e.filename)); } catch {} });
  await db.execute({ sql: 'DELETE FROM evidence WHERE sanction_id=?', args: [sid] });
  await db.execute({ sql: 'DELETE FROM sanctions WHERE id=?', args: [sid] });
  await db.execute({ sql: 'INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)', args: ['remove', 'sanction', san.date, san.note || null, null, new Date().toISOString()] });
  res.json({ ok: true });
});

app.delete('/api/evidence/:id', auth, async (req, res) => {
  const db  = getUserDb(req.session.userId);
  const eid = parseInt(req.params.id);
  const r   = await db.execute({ sql: 'SELECT * FROM evidence WHERE id=?', args: [eid] });
  const ev  = r.rows[0];
  if (!ev) return res.status(404).json({ error: 'No encontrado' });
  try { fs.unlinkSync(path.join(EV_DIR, ev.filename)); } catch {}
  await db.execute({ sql: 'DELETE FROM evidence WHERE id=?', args: [eid] });
  res.json({ ok: true });
});

// ── Tickets ───────────────────────────────────────────────────────────────────
app.get('/api/tickets', auth, async (req, res) => {
  const db = getUserDb(req.session.userId);
  const r  = await db.execute('SELECT * FROM tickets ORDER BY date DESC, id DESC');
  res.json(r.rows);
});

app.post('/api/tickets', auth, async (req, res) => {
  const db   = getUserDb(req.session.userId);
  const date = req.body.date || new Date().toISOString().slice(0,10);
  const ts   = new Date().toISOString();
  const r    = await db.execute({ sql: 'INSERT INTO tickets (date, created) VALUES (?,?)', args: [date, ts] });
  await db.execute({ sql: 'INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)', args: ['add', 'ticket', date, null, null, ts] });
  res.json({ ok: true, id: Number(r.lastInsertRowid) });
});

app.delete('/api/tickets/:id', auth, async (req, res) => {
  const db  = getUserDb(req.session.userId);
  const tid = parseInt(req.params.id);
  const r   = await db.execute({ sql: 'SELECT * FROM tickets WHERE id=?', args: [tid] });
  const tk  = r.rows[0];
  if (!tk) return res.status(403).json({ error: 'Sin permiso' });
  await db.execute({ sql: 'DELETE FROM tickets WHERE id=?', args: [tid] });
  await db.execute({ sql: 'INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)', args: ['remove', 'ticket', tk.date, null, null, new Date().toISOString()] });
  res.json({ ok: true });
});

// ── Objetivos ─────────────────────────────────────────────────────────────────
app.get('/api/goals', auth, async (req, res) => {
  const db = getUserDb(req.session.userId);
  const r  = await db.execute('SELECT type, goal FROM goals');
  const result = {};
  r.rows.forEach(row => result[row.type] = row.goal);
  res.json(result);
});

app.post('/api/goals', auth, async (req, res) => {
  const db = getUserDb(req.session.userId);
  await db.execute({ sql: 'INSERT INTO goals (type, goal) VALUES (?,?) ON CONFLICT(type) DO UPDATE SET goal=excluded.goal', args: [req.body.type, req.body.goal] });
  res.json({ ok: true });
});

// ── Historial ─────────────────────────────────────────────────────────────────
app.get('/api/history', auth, async (req, res) => {
  const db = getUserDb(req.session.userId);
  const r  = await db.execute('SELECT * FROM history ORDER BY ts DESC');
  const rows = r.rows.map(row => ({ ...row, evidence: row.evidence ? JSON.parse(row.evidence) : null }));
  res.json(rows);
});

// ── Stats comparativa (solo lectura) ──────────────────────────────────────────
app.get('/api/stats', auth, async (req, res) => {
  const ur = await mainDb.execute('SELECT id, username, color, avatar FROM users');
  const result = [];
  for (const u of ur.rows) {
    const db = getUserDb(Number(u.id));
    const sr = await db.execute('SELECT date FROM sanctions');
    const tr = await db.execute('SELECT date FROM tickets');
    result.push({ id: u.id, username: u.username, color: u.color, avatar: u.avatar, sanctions: sr.rows.map(r=>r.date), tickets: tr.rows.map(r=>r.date) });
  }
  res.json(result);
});

// ── Arranque ──────────────────────────────────────────────────────────────────
initMainDb().then(() => {
  app.listen(PORT, () => {
    const ifaces = require('os').networkInterfaces();
    const ips = Object.values(ifaces).flat().filter(i => i.family==='IPv4'&&!i.internal).map(i=>i.address);
    console.log(`\n✅ Sanction Counter Web en:`);
    console.log(`   → http://localhost:${PORT}`);
    ips.forEach(ip => console.log(`   → http://${ip}:${PORT}  (red local)`));
    console.log('');
  });
}).catch(e => { console.error('Error iniciando DB:', e); process.exit(1); });
