const express  = require('express');
const session  = require('express-session');
const bcrypt   = require('bcryptjs');
const multer   = require('multer');
const path     = require('path');
const fs       = require('fs');
const Database = require('better-sqlite3');

const app    = express();
const PORT   = 3000;
const DATA   = path.join(__dirname, 'data');
const EV_DIR = path.join(DATA, 'evidence');
const AV_DIR = path.join(DATA, 'avatars');
const USERS_DB_DIR = path.join(DATA, 'users');

[EV_DIR, AV_DIR, USERS_DB_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ── DB central (usuarios) ─────────────────────────────────────────────────────
const mainDb = new Database(path.join(DATA, 'main.db'));
mainDb.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id                INTEGER PRIMARY KEY AUTOINCREMENT,
    username          TEXT UNIQUE NOT NULL,
    password          TEXT NOT NULL,
    color             TEXT NOT NULL DEFAULT '#6366f1',
    avatar            TEXT,
    security_question TEXT,
    security_answer   TEXT,
    created           TEXT NOT NULL
  )
`);
try { mainDb.exec('ALTER TABLE users ADD COLUMN security_question TEXT'); } catch {}
try { mainDb.exec('ALTER TABLE users ADD COLUMN security_answer TEXT'); } catch {}

// ── DB por usuario ────────────────────────────────────────────────────────────
function getUserDb(userId) {
  const db = new Database(path.join(USERS_DB_DIR, `${userId}.db`));
  db.exec(`
    CREATE TABLE IF NOT EXISTS sanctions (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      date    TEXT NOT NULL,
      note    TEXT,
      created TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS evidence (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      sanction_id INTEGER NOT NULL,
      filename    TEXT    NOT NULL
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
      id         INTEGER PRIMARY KEY AUTOINCREMENT,
      action     TEXT NOT NULL,
      type       TEXT NOT NULL,
      date       TEXT NOT NULL,
      note       TEXT,
      evidence   TEXT,
      ts         TEXT NOT NULL
    )
  `);
  return db;
}

// ── Multer evidencias ─────────────────────────────────────────────────────────
const evStorage = multer.diskStorage({
  destination: EV_DIR,
  filename: (_, file, cb) => cb(null, `${Date.now()}_${file.originalname.replace(/[^a-z0-9.]/gi,'_')}`)
});
const upload = multer({ storage: evStorage, limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, f.mimetype.startsWith('image/')) });

// ── Multer avatares ───────────────────────────────────────────────────────────
const avStorage = multer.diskStorage({
  destination: AV_DIR,
  filename: (_, file, cb) => cb(null, `${Date.now()}_${file.originalname.replace(/[^a-z0-9.]/gi,'_')}`)
});
const uploadAvatar = multer({ storage: avStorage, limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_, f, cb) => cb(null, f.mimetype.startsWith('image/')) });

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: 'sanction-web-secret-2024',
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
app.post('/api/register', uploadAvatar.single('avatar'), (req, res) => {
  const { username, password, color, security_question, security_answer } = req.body;
  if (!username?.trim() || !password) return res.status(400).json({ error: 'Faltan datos' });
  if (!security_question?.trim() || !security_answer?.trim()) return res.status(400).json({ error: 'Pregunta y respuesta de seguridad requeridas' });
  const avatar = req.file ? req.file.filename : null;
  try {
    const user = mainDb.prepare(
      'INSERT INTO users (username, password, color, avatar, security_question, security_answer, created) VALUES (?,?,?,?,?,?,?)'
    ).run(username.trim(), bcrypt.hashSync(password, 10), color || '#6366f1', avatar, security_question.trim(), security_answer.trim().toLowerCase(), new Date().toISOString());
    const id = user.lastInsertRowid;
    getUserDb(id).close();
    req.session.userId = id; req.session.username = username.trim();
    req.session.color = color || '#6366f1'; req.session.avatar = avatar;
    res.json({ ok: true, username: username.trim(), color: color || '#6366f1', avatar });
  } catch (e) {
    if (avatar) try { fs.unlinkSync(path.join(AV_DIR, avatar)); } catch {}
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'Usuario ya existe' });
    res.status(500).json({ error: 'Error interno' });
  }
});

// ── Recuperar contraseña ──────────────────────────────────────────────────────
app.post('/api/get-security-question', (req, res) => {
  const user = mainDb.prepare('SELECT security_question FROM users WHERE LOWER(username)=LOWER(?)').get(req.body.username || '');
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  res.json({ question: user.security_question });
});

app.post('/api/reset-password', (req, res) => {
  const { username, security_answer, new_password } = req.body;
  if (!new_password) return res.status(400).json({ error: 'Nueva contraseña requerida' });
  const user = mainDb.prepare('SELECT * FROM users WHERE LOWER(username)=LOWER(?)').get(username || '');
  if (!user) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (user.security_answer !== security_answer?.trim().toLowerCase()) return res.status(401).json({ error: 'Respuesta incorrecta' });
  mainDb.prepare('UPDATE users SET password=? WHERE id=?').run(bcrypt.hashSync(new_password, 10), user.id);
  res.json({ ok: true });
});

// ── Borrar cuenta propia ──────────────────────────────────────────────────────
app.delete('/api/users/me', auth, (req, res) => {
  const uid = req.session.userId;
  const user = mainDb.prepare('SELECT avatar FROM users WHERE id=?').get(uid);
  if (user?.avatar) try { fs.unlinkSync(path.join(AV_DIR, user.avatar)); } catch {}
  // Borrar evidencias del usuario
  const udb = getUserDb(uid);
  const evFiles = udb.prepare('SELECT filename FROM evidence').all();
  evFiles.forEach(e => { try { fs.unlinkSync(path.join(EV_DIR, e.filename)); } catch {} });
  udb.close();
  try { fs.unlinkSync(path.join(USERS_DB_DIR, `${uid}.db`)); } catch {}
  mainDb.prepare('DELETE FROM users WHERE id=?').run(uid);
  req.session.destroy();
  res.json({ ok: true });
});

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  const user = mainDb.prepare('SELECT * FROM users WHERE LOWER(username)=LOWER(?)').get(username || '');
  if (!user || !bcrypt.compareSync(password, user.password))
    return res.status(401).json({ error: 'Credenciales incorrectas' });
  req.session.userId = user.id; req.session.username = user.username;
  req.session.color = user.color; req.session.avatar = user.avatar;
  res.json({ ok: true, username: user.username, color: user.color, avatar: user.avatar });
});

app.post('/api/logout', (req, res) => { req.session.destroy(); res.json({ ok: true }); });

app.get('/api/me', (req, res) => {
  if (!req.session.userId) return res.json({ logged: false });
  res.json({ logged: true, username: req.session.username, color: req.session.color, avatar: req.session.avatar });
});

app.get('/api/users', auth, (req, res) => {
  const users = mainDb.prepare('SELECT id, username, color, avatar, created FROM users').all();
  res.json(users);
});

// ── Sanciones ─────────────────────────────────────────────────────────────────
app.get('/api/sanctions', auth, (req, res) => {
  const db = getUserDb(req.session.userId);
  const sanctions = db.prepare('SELECT * FROM sanctions ORDER BY date DESC, id DESC').all();
  sanctions.forEach(s => {
    s.evidence = db.prepare('SELECT id, filename FROM evidence WHERE sanction_id=?').all(s.id);
  });
  db.close();
  res.json(sanctions);
});

app.post('/api/sanctions', auth, upload.array('evidence', 20), (req, res) => {
  const db   = getUserDb(req.session.userId);
  const date = req.body.date || new Date().toISOString().slice(0,10);
  const ts   = new Date().toISOString();
  const r    = db.prepare('INSERT INTO sanctions (date, note, created) VALUES (?,?,?)').run(date, req.body.note || null, ts);
  const sid  = r.lastInsertRowid;
  const filenames = [];
  if (req.files?.length) {
    const ins = db.prepare('INSERT INTO evidence (sanction_id, filename) VALUES (?,?)');
    req.files.forEach(f => { ins.run(sid, f.filename); filenames.push(f.filename); });
  }
  db.prepare('INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)').run('add', 'sanction', date, req.body.note || null, filenames.length ? JSON.stringify(filenames) : null, ts);
  db.close();
  res.json({ ok: true, id: sid });
});

app.delete('/api/sanctions/:id', auth, (req, res) => {
  const db  = getUserDb(req.session.userId);
  const sid = parseInt(req.params.id);
  const san = db.prepare('SELECT * FROM sanctions WHERE id=?').get(sid);
  if (!san) { db.close(); return res.status(403).json({ error: 'Sin permiso' }); }
  const evs = db.prepare('SELECT filename FROM evidence WHERE sanction_id=?').all(sid);
  evs.forEach(e => { try { fs.unlinkSync(path.join(EV_DIR, e.filename)); } catch {} });
  db.prepare('DELETE FROM evidence WHERE sanction_id=?').run(sid);
  db.prepare('DELETE FROM sanctions WHERE id=?').run(sid);
  db.prepare('INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)').run('remove', 'sanction', san.date, san.note || null, null, new Date().toISOString());
  db.close();
  res.json({ ok: true });
});

app.delete('/api/evidence/:id', auth, (req, res) => {
  const db  = getUserDb(req.session.userId);
  const eid = parseInt(req.params.id);
  const ev  = db.prepare('SELECT * FROM evidence WHERE id=?').get(eid);
  if (!ev) { db.close(); return res.status(404).json({ error: 'No encontrado' }); }
  try { fs.unlinkSync(path.join(EV_DIR, ev.filename)); } catch {}
  db.prepare('DELETE FROM evidence WHERE id=?').run(eid);
  db.close();
  res.json({ ok: true });
});

// ── Tickets ───────────────────────────────────────────────────────────────────
app.get('/api/tickets', auth, (req, res) => {
  const db = getUserDb(req.session.userId);
  const tickets = db.prepare('SELECT * FROM tickets ORDER BY date DESC, id DESC').all();
  db.close();
  res.json(tickets);
});

app.post('/api/tickets', auth, (req, res) => {
  const db   = getUserDb(req.session.userId);
  const date = req.body.date || new Date().toISOString().slice(0,10);
  const ts   = new Date().toISOString();
  const r    = db.prepare('INSERT INTO tickets (date, created) VALUES (?,?)').run(date, ts);
  db.prepare('INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)').run('add', 'ticket', date, null, null, ts);
  db.close();
  res.json({ ok: true, id: r.lastInsertRowid });
});

app.delete('/api/tickets/:id', auth, (req, res) => {
  const db  = getUserDb(req.session.userId);
  const tid = parseInt(req.params.id);
  const tk  = db.prepare('SELECT * FROM tickets WHERE id=?').get(tid);
  if (!tk) { db.close(); return res.status(403).json({ error: 'Sin permiso' }); }
  db.prepare('DELETE FROM tickets WHERE id=?').run(tid);
  db.prepare('INSERT INTO history (action, type, date, note, evidence, ts) VALUES (?,?,?,?,?,?)').run('remove', 'ticket', tk.date, null, null, new Date().toISOString());
  db.close();
  res.json({ ok: true });
});

// ── Objetivos ─────────────────────────────────────────────────────────────────
app.get('/api/goals', auth, (req, res) => {
  const db     = getUserDb(req.session.userId);
  const rows   = db.prepare('SELECT type, goal FROM goals').all();
  db.close();
  const result = {};
  rows.forEach(r => result[r.type] = r.goal);
  res.json(result);
});

app.post('/api/goals', auth, (req, res) => {
  const db = getUserDb(req.session.userId);
  db.prepare('INSERT INTO goals (type, goal) VALUES (?,?) ON CONFLICT(type) DO UPDATE SET goal=excluded.goal').run(req.body.type, req.body.goal);
  db.close();
  res.json({ ok: true });
});

// ── Historial ─────────────────────────────────────────────────────────────────
app.get('/api/history', auth, (req, res) => {
  const db   = getUserDb(req.session.userId);
  const rows = db.prepare('SELECT * FROM history ORDER BY ts DESC').all();
  db.close();
  rows.forEach(r => { if (r.evidence) r.evidence = JSON.parse(r.evidence); });
  res.json(rows);
});

// ── Stats comparativa (solo lectura) ──────────────────────────────────────────
app.get('/api/stats', auth, (req, res) => {
  const users = mainDb.prepare('SELECT id, username, color, avatar FROM users').all();
  const result = users.map(u => {
    const db = getUserDb(u.id);
    const sanctions = db.prepare('SELECT date FROM sanctions').all().map(r => r.date);
    const tickets   = db.prepare('SELECT date FROM tickets').all().map(r => r.date);
    db.close();
    return { id: u.id, username: u.username, color: u.color, avatar: u.avatar, sanctions, tickets };
  });
  res.json(result);
});

app.listen(PORT, () => {
  const ifaces = require('os').networkInterfaces();
  const ips = Object.values(ifaces).flat().filter(i => i.family==='IPv4'&&!i.internal).map(i=>i.address);
  console.log(`\n✅ Sanction Counter Web en:`);
  console.log(`   → http://localhost:${PORT}`);
  ips.forEach(ip => console.log(`   → http://${ip}:${PORT}  (red local)`));
  console.log('');
});
