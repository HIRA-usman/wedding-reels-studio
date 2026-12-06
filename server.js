const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || __dirname;
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safeName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}-${safeName}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 },
});

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, X-User-Id, X-Session-Token');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));

function getGoogleClientId() {
  if (process.env.GOOGLE_CLIENT_ID) return process.env.GOOGLE_CLIENT_ID.trim();
  const row = db.get("SELECT value FROM settings WHERE key = 'google_client_id'");
  return row ? (row.value || '').trim() : '';
}

function getReelsWithAssignees() {
  const reels = db.all('SELECT * FROM reels ORDER BY created_at DESC, id DESC');
  const assignments = db.all(`
    SELECT ra.reel_id, p.id, p.name, p.role, p.avatar_color, p.avatar_url
    FROM reel_assignees ra
    JOIN people p ON p.id = ra.person_id
  `);

  const byReel = new Map();
  for (const row of assignments) {
    if (!byReel.has(row.reel_id)) byReel.set(row.reel_id, []);
    byReel.get(row.reel_id).push({
      id: row.id,
      name: row.name,
      role: row.role,
      avatar_color: row.avatar_color,
      avatar_url: row.avatar_url || '',
    });
  }

  const msgCounts = db.all(
    'SELECT reel_id, COUNT(*) AS cnt FROM messages WHERE reel_id IS NOT NULL GROUP BY reel_id'
  );
  const countMap = new Map(msgCounts.map((c) => [c.reel_id, c.cnt]));

  return reels.map((reel) => ({
    ...reel,
    assignees: byReel.get(reel.id) || [],
    message_count: countMap.get(reel.id) || 0,
  }));
}

function setReelAssignees(reelId, assigneeIds) {
  db.run('DELETE FROM reel_assignees WHERE reel_id = ?', [reelId]);
  if (!Array.isArray(assigneeIds) || assigneeIds.length === 0) return;
  for (const pid of assigneeIds) {
    const idNum = Number(pid);
    if (Number.isInteger(idNum) && idNum > 0) {
      db.run('INSERT OR IGNORE INTO reel_assignees (reel_id, person_id) VALUES (?, ?)', [
        reelId,
        idNum,
      ]);
    }
  }
}

// --- Config & Google Auth ---
app.get('/api/config', (_req, res) => {
  res.json({ googleClientId: getGoogleClientId() });
});

app.post('/api/config/google', (req, res) => {
  const clientId = String(req.body.googleClientId || '').trim();
  db.run(
    "INSERT INTO settings (key, value) VALUES ('google_client_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [clientId]
  );
  res.json({ googleClientId: clientId });
});

function issueSessionToken(personId) {
  const token = crypto.randomUUID();
  db.run('UPDATE people SET active_session_token = ? WHERE id = ?', [token, personId]);
  return token;
}

function checkSessionMiddleware(req, res, next) {
  const userId = Number(req.headers['x-user-id']);
  const token = String(req.headers['x-session-token'] || '').trim();
  if (!userId || !token) return next();

  const row = db.get('SELECT active_session_token FROM people WHERE id = ?', [userId]);
  if (row && row.active_session_token && row.active_session_token !== token) {
    return res.status(401).json({
      error: 'This email is now logged in on another device.',
      code: 'SESSION_REPLACED',
    });
  }
  next();
}

app.use('/api', checkSessionMiddleware);

app.get('/api/auth/session', (req, res) => {
  const userId = Number(req.query.user_id);
  const token = String(req.query.token || '').trim();
  if (!userId || !token) return res.json({ valid: false });
  const row = db.get('SELECT active_session_token FROM people WHERE id = ?', [userId]);
  if (!row) return res.json({ valid: false });
  const valid = !row.active_session_token || row.active_session_token === token;
  res.json({ valid });
});

app.post('/api/auth/logout', (req, res) => {
  const userId = Number(req.body.user_id);
  const token = String(req.body.token || '').trim();
  if (userId) {
    const row = db.get('SELECT active_session_token FROM people WHERE id = ?', [userId]);
    if (row && (!token || row.active_session_token === token)) {
      db.run("UPDATE people SET active_session_token = '' WHERE id = ?", [userId]);
    }
  }
  res.json({ ok: true });
});

app.post('/api/auth/google', async (req, res) => {
  const { credential } = req.body;
  if (!credential) {
    return res.status(400).json({ error: 'Google credential token is required' });
  }

  try {
    const verifyRes = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
    );
    if (!verifyRes.ok) {
      return res.status(401).json({ error: 'Invalid Google sign-in token' });
    }
    const payload = await verifyRes.json();
    const expectedClientId = getGoogleClientId();
    if (expectedClientId && payload.aud !== expectedClientId) {
      return res.status(401).json({ error: 'Google Client ID mismatch' });
    }

    const googleSub = payload.sub || '';
    const email = (payload.email || '').toLowerCase();
    const name = (payload.name || payload.given_name || email.split('@')[0] || 'Guest').trim();
    const avatarUrl = payload.picture || '';
    const palette = ['#e11d48', '#d97706', '#2563eb', '#7c3aed', '#059669', '#db2777'];

    let person =
      (googleSub && db.get('SELECT * FROM people WHERE google_sub = ?', [googleSub])) ||
      (email && db.get('SELECT * FROM people WHERE lower(email) = ?', [email]));

    if (person) {
      db.run(
        'UPDATE people SET name = ?, email = ?, google_sub = ?, avatar_url = ? WHERE id = ?',
        [name, email, googleSub, avatarUrl, person.id]
      );
      person = db.get('SELECT id, name, role, avatar_color, email, avatar_url FROM people WHERE id = ?', [person.id]);
    } else {
      const color = palette[Math.floor(Math.random() * palette.length)];
      const result = db.run(
        'INSERT INTO people (name, role, avatar_color, email, google_sub, avatar_url) VALUES (?, ?, ?, ?, ?, ?)',
        [name, 'Cousin', color, email, googleSub, avatarUrl]
      );
      person = db.get('SELECT id, name, role, avatar_color, email, avatar_url FROM people WHERE id = ?', [result.lastInsertRowid]);
    }

    const sessionToken = issueSessionToken(person.id);
    res.json({ ...person, session_token: sessionToken });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(500).json({ error: 'Could not verify Google account' });
  }
});

app.post('/api/auth/guest', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const role = String(req.body.role || 'Cousin').trim() || 'Cousin';
  if (!name) {
    return res.status(400).json({ error: 'Name is required' });
  }

  let person = email
    ? db.get('SELECT * FROM people WHERE lower(email) = ?', [email])
    : db.get('SELECT * FROM people WHERE lower(name) = ?', [name.toLowerCase()]);

  if (person) {
    db.run('UPDATE people SET name = ?, role = ? WHERE id = ?', [name, role, person.id]);
    person = db.get('SELECT id, name, role, avatar_color, email, avatar_url FROM people WHERE id = ?', [person.id]);
  } else {
    const palette = ['#e11d48', '#d97706', '#2563eb', '#7c3aed', '#059669', '#db2777'];
    const color = palette[Math.floor(Math.random() * palette.length)];
    const result = db.run(
      'INSERT INTO people (name, role, avatar_color, email) VALUES (?, ?, ?, ?)',
      [name, role, color, email]
    );
    person = db.get('SELECT id, name, role, avatar_color, email, avatar_url FROM people WHERE id = ?', [result.lastInsertRowid]);
  }

  const sessionToken = issueSessionToken(person.id);
  res.json({ ...person, session_token: sessionToken });
});

// --- People ---
app.get('/api/people', (_req, res) => {
  res.json(db.all('SELECT id, name, role, avatar_color, email, avatar_url, created_at FROM people ORDER BY id ASC'));
});

app.post('/api/people', (req, res) => {
  const { name, role = 'Cousin', avatar_color = '#e11d48' } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Name is required' });
  }
  const result = db.run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', [
    name.trim(),
    role.trim() || 'Cousin',
    avatar_color,
  ]);
  const created = db.get('SELECT * FROM people WHERE id = ?', [result.lastInsertRowid]);
  res.status(201).json(created);
});

app.delete('/api/people/:id', (req, res) => {
  db.run('DELETE FROM people WHERE id = ?', [Number(req.params.id)]);
  res.json({ ok: true });
});

// --- Reels ---
app.get('/api/reels', (_req, res) => {
  res.json(getReelsWithAssignees());
});

async function fetchInstagramThumbnail(igUrl) {
  if (!igUrl || !/^https?:\/\/(www\.)?instagram\.com\//i.test(igUrl)) return '';
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(igUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WeddingReelsBot/1.0)',
        Accept: 'text/html',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return '';
    const html = await res.text();
    const match =
      html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
      html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    return match ? match[1].replace(/&amp;/g, '&') : '';
  } catch {
    return '';
  }
}

app.post(
  '/api/reels',
  upload.fields([
    { name: 'video', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  async (req, res) => {
    const {
      title,
      ceremony = 'Sangeet',
      instagram_url = '',
      part_label = 'Standalone',
      series_name = '',
      cast_size = '2 People (Duo)',
      status = 'Idea',
      notes = '',
      assignee_ids = '[]',
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ error: 'Reel title is required' });
    }

    let parsedAssignees = [];
    try {
      parsedAssignees = typeof assignee_ids === 'string' ? JSON.parse(assignee_ids) : assignee_ids;
    } catch {
      parsedAssignees = [];
    }

    const videoFile = req.files?.video?.[0];
    const coverFile = req.files?.cover?.[0];
    const videoFilename = videoFile ? videoFile.filename : '';
    const coverFilename = coverFile ? coverFile.filename : '';
    const igTrimmed = instagram_url.trim();
    const thumbnailUrl = !coverFilename && igTrimmed ? await fetchInstagramThumbnail(igTrimmed) : '';

    const result = db.run(
      `INSERT INTO reels (title, ceremony, instagram_url, video_filename, cover_filename, thumbnail_url, part_label, series_name, cast_size, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        title.trim(),
        ceremony,
        igTrimmed,
        videoFilename,
        coverFilename,
        thumbnailUrl,
        part_label,
        series_name.trim(),
        cast_size,
        status,
        notes.trim(),
      ]
    );

    const reelId = Number(result.lastInsertRowid);
    setReelAssignees(reelId, parsedAssignees);

    const created = getReelsWithAssignees().find((r) => r.id === reelId);
    res.status(201).json(created);
  }
);

app.patch('/api/reels/:id', (req, res) => {
  const reelId = Number(req.params.id);
  const existing = db.get('SELECT * FROM reels WHERE id = ?', [reelId]);
  if (!existing) {
    return res.status(404).json({ error: 'Reel not found' });
  }

  const fields = [
    'title',
    'ceremony',
    'instagram_url',
    'part_label',
    'series_name',
    'cast_size',
    'status',
    'notes',
  ];
  const updates = [];
  const values = [];

  for (const field of fields) {
    if (req.body[field] !== undefined) {
      updates.push(`${field} = ?`);
      values.push(typeof req.body[field] === 'string' ? req.body[field].trim() : req.body[field]);
    }
  }

  if (updates.length > 0) {
    values.push(reelId);
    db.run(`UPDATE reels SET ${updates.join(', ')} WHERE id = ?`, values);
  }

  if (req.body.assignee_ids !== undefined) {
    setReelAssignees(reelId, req.body.assignee_ids);
  }

  const updated = getReelsWithAssignees().find((r) => r.id === reelId);
  res.json(updated);
});

app.delete('/api/reels/:id', (req, res) => {
  const reelId = Number(req.params.id);
  const existing = db.get('SELECT video_filename, cover_filename FROM reels WHERE id = ?', [reelId]);
  if (existing) {
    for (const fname of [existing.video_filename, existing.cover_filename]) {
      if (fname) {
        const filePath = path.join(UPLOADS_DIR, fname);
        if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      }
    }
  }
  db.run('DELETE FROM reels WHERE id = ?', [reelId]);
  res.json({ ok: true });
});

// --- Inspos / Moodboard ---
app.get('/api/inspos', (_req, res) => {
  const rows = db.all(`
    SELECT i.*, p.name AS added_by_name, p.avatar_url AS added_by_avatar_url
    FROM inspos i
    LEFT JOIN people p ON p.id = i.added_by
    ORDER BY i.created_at DESC, i.id DESC
  `);
  res.json(rows);
});

app.post('/api/inspos', upload.single('image'), (req, res) => {
  const {
    title,
    category = 'Outfit',
    ceremony = 'Sangeet',
    image_url = '',
    notes = '',
    added_by = null,
  } = req.body;

  if (!title || !title.trim()) {
    return res.status(400).json({ error: 'Inspo title is required' });
  }

  const imageFilename = req.file ? req.file.filename : '';
  const result = db.run(
    `INSERT INTO inspos (title, category, ceremony, image_filename, image_url, notes, added_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      title.trim(),
      category,
      ceremony,
      imageFilename,
      image_url.trim(),
      notes.trim(),
      added_by ? Number(added_by) : null,
    ]
  );

  const created = db.get(
    `SELECT i.*, p.name AS added_by_name, p.avatar_url AS added_by_avatar_url
     FROM inspos i
     LEFT JOIN people p ON p.id = i.added_by
     WHERE i.id = ?`,
    [result.lastInsertRowid]
  );
  res.status(201).json(created);
});

app.delete('/api/inspos/:id', (req, res) => {
  const inspoId = Number(req.params.id);
  const existing = db.get('SELECT image_filename FROM inspos WHERE id = ?', [inspoId]);
  if (existing && existing.image_filename) {
    const filePath = path.join(UPLOADS_DIR, existing.image_filename);
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  db.run('DELETE FROM inspos WHERE id = ?', [inspoId]);
  res.json({ ok: true });
});

// --- Messages (In-app Chat) ---
app.get('/api/messages/export', (_req, res) => {
  const rows = db.all(
    `SELECT m.id, m.created_at, m.msg_type, m.body,
            s.name AS sender_name, s.email AS sender_email,
            rec.name AS recipient_name, r.title AS reel_title
     FROM messages m
     LEFT JOIN people s ON s.id = m.sender_id
     LEFT JOIN people rec ON rec.id = m.recipient_id
     LEFT JOIN reels r ON r.id = m.reel_id
     ORDER BY m.created_at ASC, m.id ASC`
  );
  res.setHeader('Content-Disposition', 'attachment; filename="wedding-chat-history.json"');
  res.json(rows);
});

app.get('/api/messages', (req, res) => {
  const { channel = 'group', user_id, peer_id, reel_id } = req.query;

  let rows;
  if (channel === 'reel' && reel_id) {
    rows = db.all(
      `SELECT m.*,
              s.name AS sender_name, s.avatar_color AS sender_color, s.avatar_url AS sender_avatar_url, s.role AS sender_role,
              r.title AS reel_title
       FROM messages m
       LEFT JOIN people s ON s.id = m.sender_id
       LEFT JOIN reels r ON r.id = m.reel_id
       WHERE m.reel_id = ? AND m.recipient_id IS NULL
       ORDER BY m.created_at ASC, m.id ASC`,
      [Number(reel_id)]
    );
  } else if (channel === 'dm' && user_id && peer_id) {
    const u = Number(user_id);
    const p = Number(peer_id);
    rows = db.all(
      `SELECT m.*,
              s.name AS sender_name, s.avatar_color AS sender_color, s.avatar_url AS sender_avatar_url, s.role AS sender_role,
              r.title AS reel_title
       FROM messages m
       LEFT JOIN people s ON s.id = m.sender_id
       LEFT JOIN reels r ON r.id = m.reel_id
       WHERE (m.sender_id = ? AND m.recipient_id = ?)
          OR (m.sender_id = ? AND m.recipient_id = ?)
       ORDER BY m.created_at ASC, m.id ASC`,
      [u, p, p, u]
    );
  } else {
    rows = db.all(
      `SELECT m.*,
              s.name AS sender_name, s.avatar_color AS sender_color, s.avatar_url AS sender_avatar_url, s.role AS sender_role,
              r.title AS reel_title
       FROM messages m
       LEFT JOIN people s ON s.id = m.sender_id
       LEFT JOIN reels r ON r.id = m.reel_id
       WHERE m.recipient_id IS NULL AND m.reel_id IS NULL
       ORDER BY m.created_at ASC, m.id ASC`
    );
  }

  res.json(rows);
});

app.post('/api/messages', (req, res) => {
  const { sender_id, recipient_id = null, reel_id = null, msg_type = 'text', body } = req.body;
  if (!body || !body.trim()) {
    return res.status(400).json({ error: 'Message body is required' });
  }
  if (!sender_id) {
    return res.status(400).json({ error: 'Sender is required' });
  }

  const safeType = msg_type === 'sticker' ? 'sticker' : 'text';

  const result = db.run(
    'INSERT INTO messages (sender_id, recipient_id, reel_id, msg_type, body) VALUES (?, ?, ?, ?, ?)',
    [
      Number(sender_id),
      recipient_id ? Number(recipient_id) : null,
      reel_id ? Number(reel_id) : null,
      safeType,
      body.trim(),
    ]
  );

  const created = db.get(
    `SELECT m.*,
            s.name AS sender_name, s.avatar_color AS sender_color, s.avatar_url AS sender_avatar_url, s.role AS sender_role,
            r.title AS reel_title
     FROM messages m
     LEFT JOIN people s ON s.id = m.sender_id
     LEFT JOIN reels r ON r.id = m.reel_id
     WHERE m.id = ?`,
    [result.lastInsertRowid]
  );

  res.status(201).json(created);
});

db.initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Wedding Reels Tracker running at http://localhost:${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Failed to initialize database:', err);
    process.exit(1);
  });
