const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const DATA_DIR = process.env.DATA_DIR || __dirname;
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const DB_PATH = path.join(DATA_DIR, 'wedding_reels.db');

let sqlDb = null;

function persist() {
  if (!sqlDb) return;
  const data = sqlDb.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

async function initDb() {
  const SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    sqlDb = new SQL.Database(fileBuffer);
  } else {
    sqlDb = new SQL.Database();
  }

  sqlDb.run('PRAGMA foreign_keys = ON;');
  sqlDb.run(`
    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT DEFAULT 'Cousin',
      avatar_color TEXT DEFAULT '#e11d48',
      email TEXT DEFAULT '',
      google_sub TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      active_session_token TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS reels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      ceremony TEXT DEFAULT 'Sangeet',
      instagram_url TEXT DEFAULT '',
      video_filename TEXT DEFAULT '',
      cover_filename TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      part_label TEXT DEFAULT 'Standalone',
      series_name TEXT DEFAULT '',
      cast_size TEXT DEFAULT '2 People (Duo)',
      status TEXT DEFAULT 'Idea',
      notes TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS reel_assignees (
      reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      PRIMARY KEY (reel_id, person_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
      recipient_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
      reel_id INTEGER REFERENCES reels(id) ON DELETE SET NULL,
      msg_type TEXT DEFAULT 'text',
      body TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS inspos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'Outfit',
      ceremony TEXT DEFAULT 'Sangeet',
      image_filename TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      added_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  // Safe migration for existing databases
  const cols = all('PRAGMA table_info(people)').map((c) => c.name);
  if (!cols.includes('email')) sqlDb.run("ALTER TABLE people ADD COLUMN email TEXT DEFAULT ''");
  if (!cols.includes('google_sub')) sqlDb.run("ALTER TABLE people ADD COLUMN google_sub TEXT DEFAULT ''");
  if (!cols.includes('avatar_url')) sqlDb.run("ALTER TABLE people ADD COLUMN avatar_url TEXT DEFAULT ''");
  if (!cols.includes('active_session_token')) sqlDb.run("ALTER TABLE people ADD COLUMN active_session_token TEXT DEFAULT ''");

  const msgCols = all('PRAGMA table_info(messages)').map((c) => c.name);
  if (!msgCols.includes('msg_type')) sqlDb.run("ALTER TABLE messages ADD COLUMN msg_type TEXT DEFAULT 'text'");

  const reelCols = all('PRAGMA table_info(reels)').map((c) => c.name);
  if (!reelCols.includes('cover_filename')) sqlDb.run("ALTER TABLE reels ADD COLUMN cover_filename TEXT DEFAULT ''");
  if (!reelCols.includes('thumbnail_url')) sqlDb.run("ALTER TABLE reels ADD COLUMN thumbnail_url TEXT DEFAULT ''");

  const { count } = get('SELECT COUNT(*) AS count FROM people');
  if (count === 0) {
    run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', [
      'You (Coordinator)',
      'Host',
      '#e11d48',
    ]);
    run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', [
      'Ananya',
      'Bride Side',
      '#d97706',
    ]);
    run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', [
      'Rohan',
      'Groom Side',
      '#2563eb',
    ]);
    run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', [
      'Meera',
      'Editor',
      '#7c3aed',
    ]);
  }

  persist();
}

function all(sql, params = []) {
  const stmt = sqlDb.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

function get(sql, params = []) {
  const rows = all(sql, params);
  return rows[0];
}

function run(sql, params = []) {
  sqlDb.run(sql, params);
  const lastRow = get('SELECT last_insert_rowid() AS id');
  persist();
  return { lastInsertRowid: lastRow ? lastRow.id : 0 };
}

module.exports = { initDb, all, get, run };
