const express = require('express');
const fs = require('fs');
const path = require('path');
const session = require('express-session');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data', 'maps.json');
const nodeEnvRaw = process.env.NODE_ENV;
const nodeEnv =
  nodeEnvRaw === undefined || nodeEnvRaw === null ? '' : String(nodeEnvRaw).trim();
const isProd = nodeEnv.toLowerCase() === 'production';

const DEFAULT_ADMIN_USER = 'admin';
const DEFAULT_ADMIN_PASS = 'mapvault';
const LEGACY_WEAK_ADMIN_PASS = 'mapvault123';
const PLACEHOLDER_SESSION_SECRET = 'mapvault-secret-key-change-me';

function assertProductionAuthEnv() {
  const authKeys = ['ADMIN_USER', 'ADMIN_PASS', 'SESSION_SECRET'];
  const errors = [];

  const adminUser = process.env.ADMIN_USER;
  if (adminUser == null || String(adminUser).trim() === '') {
    errors.push('ADMIN_USER must be set in production');
  }

  const adminPass = process.env.ADMIN_PASS;
  if (adminPass == null || String(adminPass).trim() === '') {
    errors.push('ADMIN_PASS must be set in production');
  } else if (adminPass === LEGACY_WEAK_ADMIN_PASS) {
    errors.push('ADMIN_PASS must not equal the legacy insecure default (mapvault123)');
  }

  const sessionSecret = process.env.SESSION_SECRET;
  if (sessionSecret == null || String(sessionSecret).trim() === '') {
    errors.push('SESSION_SECRET must be set in production');
  } else if (sessionSecret === PLACEHOLDER_SESSION_SECRET) {
    errors.push('SESSION_SECRET must not equal the insecure placeholder');
  }

  if (errors.length) {
    const bulletList = errors.map(e => `  - ${e}`).join('\n');
    // Safe diagnostics: only emitted when production startup is being refused.
    // We log presence + length only — never the variable values themselves.
    const presence = authKeys.map(key => {
      const raw = process.env[key];
      const present = raw != null && String(raw).length > 0;
      const len = present ? String(raw).length : 0;
      return `  - ${key}: present=${present}, length=${len}`;
    }).join('\n');
    const renderIndicators = [
      'RENDER',
      'RENDER_SERVICE_ID',
      'RENDER_SERVICE_NAME',
      'RENDER_INSTANCE_ID',
      'RENDER_GIT_COMMIT',
      'IS_PULL_REQUEST'
    ].map(k => {
      const v = process.env[k];
      const present = v != null && String(v).length > 0;
      return `  - ${k}: present=${present}`;
    }).join('\n');
    console.error(
      'Refusing to start: invalid production auth/session configuration:\n' +
        bulletList +
        '\n\nStartup diagnostics (no secret values shown):\n' +
        `  - NODE_ENV=${JSON.stringify(nodeEnvRaw)}\n` +
        `  - PORT set: ${process.env.PORT != null && String(process.env.PORT).length > 0}\n` +
        'Render indicators:\n' + renderIndicators + '\n' +
        'Required auth vars:\n' + presence +
        '\n\n' +
        'On Render: open your Web Service → Environment, and define each variable there ' +
        '(those Dashboard-only variables apply at runtime — a local .env file is not deployed from Git). ' +
        'Set ADMIN_USER and ADMIN_PASS explicitly (e.g. admin / mapvault) and a strong SESSION_SECRET (for example: openssl rand -hex 32). ' +
        'If you used a Blueprint (render.yaml), confirm the Blueprint sync prompted you for ADMIN_USER and ADMIN_PASS ' +
        '(declared with sync: false) and that you filled in real values for THIS service — variables set on a different ' +
        'service will not appear here.'
    );
    process.exit(1);
  }
}

if (isProd) assertProductionAuthEnv();

const ADMIN_USER = process.env.ADMIN_USER || DEFAULT_ADMIN_USER;
const ADMIN_PASS = process.env.ADMIN_PASS || DEFAULT_ADMIN_PASS;
const SESSION_SECRET = process.env.SESSION_SECRET || PLACEHOLDER_SESSION_SECRET;

if (isProd) app.set('trust proxy', 1);

// ── Ensure data file exists
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
}

function readMaps() {
  try {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}
function writeMaps(maps) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(maps, null, 2));
}

// ── Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
const sessionCookie = {
  maxAge: 1000 * 60 * 60 * 8, // 8 hours
  httpOnly: true,
  sameSite: 'lax',
  ...(isProd ? { secure: true } : { secure: false })
};
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: sessionCookie,
  proxy: isProd
}));
app.use(express.static(path.join(__dirname, 'public')));

// ── Auth middleware
function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin) return next();
  res.status(401).json({ error: 'Unauthorized' });
}

// ── Auth routes
app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (username === ADMIN_USER && password === ADMIN_PASS) {
    req.session.isAdmin = true;
    res.json({ ok: true });
  } else {
    res.status(401).json({ error: 'Invalid credentials' });
  }
});

app.post('/api/logout', (req, res) => {
  req.session.destroy(() => res.json({ ok: true }));
});

app.get('/api/me', (req, res) => {
  res.json({ isAdmin: !!(req.session && req.session.isAdmin) });
});

// ── Maps routes (public read)
app.get('/api/maps', (req, res) => {
  res.json(readMaps());
});

// ── Maps routes (admin only write)
app.post('/api/maps', requireAdmin, (req, res) => {
  const { title, url, tag, desc } = req.body;
  if (!title || !url) return res.status(400).json({ error: 'title and url are required' });
  const maps = readMaps();
  const map = { id: Date.now(), title, url, tag: tag || '', desc: desc || '', createdAt: new Date().toISOString() };
  maps.push(map);
  writeMaps(maps);
  res.json(map);
});

app.delete('/api/maps/:id', requireAdmin, (req, res) => {
  let maps = readMaps();
  const before = maps.length;
  maps = maps.filter(m => String(m.id) !== String(req.params.id));
  if (maps.length === before) return res.status(404).json({ error: 'Not found' });
  writeMaps(maps);
  res.json({ ok: true });
});

app.put('/api/maps/:id', requireAdmin, (req, res) => {
  const maps = readMaps();
  const idx = maps.findIndex(m => String(m.id) === String(req.params.id));
  if (idx === -1) return res.status(404).json({ error: 'Not found' });
  const { title, url, tag, desc } = req.body;
  maps[idx] = { ...maps[idx], title: title || maps[idx].title, url: url || maps[idx].url, tag: tag ?? maps[idx].tag, desc: desc ?? maps[idx].desc };
  writeMaps(maps);
  res.json(maps[idx]);
});

// ── Serve admin page only from /admin (not directly guessable)
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.listen(PORT, () => console.log(`MapVault running on port ${PORT}`));
