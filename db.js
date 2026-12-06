const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

const USE_PG = Boolean(process.env.DATABASE_URL);
const { Pool } = USE_PG ? require('pg') : {};
const DATA_DIR = process.env.DATA_DIR || __dirname;
const DB_PATH = path.join(DATA_DIR, 'wedding_reels.db');

let sqlDb = null;
let pgPool = null;

function persist() {
  if (!sqlDb) return;
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = sqlDb.export();
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

function toPgSql(sql) {
  let idx = 0;
  return sql.replace(/\?/g, () => `$${++idx}`);
}

async function all(sql, params = []) {
  if (USE_PG) {
    const res = await pgPool.query(toPgSql(sql), params);
    return res.rows;
  }
  const stmt = sqlDb.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

async function get(sql, params = []) {
  const rows = await all(sql, params);
  return rows[0];
}

async function run(sql, params = []) {
  if (USE_PG) {
    let pgSql = toPgSql(sql).trim();
    const isInsert = /^INSERT\s+/i.test(pgSql);
    if (isInsert && !/ON\s+CONFLICT/i.test(pgSql) && !/RETURNING\s+/i.test(pgSql)) {
      pgSql += ' RETURNING id';
    }
    const res = await pgPool.query(pgSql, params);
    return { lastInsertRowid: res.rows?.[0]?.id || 0 };
  }

  sqlDb.run(sql, params);
  const stmt = sqlDb.prepare('SELECT last_insert_rowid() AS id');
  let id = 0;
  if (stmt.step()) id = stmt.getAsObject().id;
  stmt.free();
  persist();
  return { lastInsertRowid: id };
}

async function initPgSchema() {
  await pgPool.query(`
    CREATE TABLE IF NOT EXISTS people (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT DEFAULT 'Cousin',
      avatar_color TEXT DEFAULT '#7c5dfa',
      email TEXT DEFAULT '',
      google_sub TEXT DEFAULT '',
      avatar_url TEXT DEFAULT '',
      active_session_token TEXT DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS reels (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      ceremony TEXT DEFAULT 'Sangeet',
      instagram_url TEXT DEFAULT '',
      video_filename TEXT DEFAULT '',
      cover_filename TEXT DEFAULT '',
      cover_data TEXT DEFAULT '',
      thumbnail_url TEXT DEFAULT '',
      part_label TEXT DEFAULT 'Standalone',
      series_name TEXT DEFAULT '',
      cast_size TEXT DEFAULT '2 People (Duo)',
      status TEXT DEFAULT 'Idea',
      notes TEXT DEFAULT '',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS reel_assignees (
      reel_id INTEGER NOT NULL REFERENCES reels(id) ON DELETE CASCADE,
      person_id INTEGER NOT NULL REFERENCES people(id) ON DELETE CASCADE,
      PRIMARY KEY (reel_id, person_id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id SERIAL PRIMARY KEY,
      sender_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
      recipient_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
      reel_id INTEGER REFERENCES reels(id) ON DELETE SET NULL,
      msg_type TEXT DEFAULT 'text',
      body TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS inspos (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      category TEXT DEFAULT 'Outfit',
      ceremony TEXT DEFAULT 'Sangeet',
      image_filename TEXT DEFAULT '',
      image_data TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      added_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function initSqliteSchema() {
  sqlDb.run('PRAGMA foreign_keys = ON;');
  sqlDb.run(`
    CREATE TABLE IF NOT EXISTS people (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT DEFAULT 'Cousin',
      avatar_color TEXT DEFAULT '#7c5dfa',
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
      cover_data TEXT DEFAULT '',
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
      image_data TEXT DEFAULT '',
      image_url TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      added_by INTEGER REFERENCES people(id) ON DELETE SET NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);

  const cols = (await all('PRAGMA table_info(people)')).map((c) => c.name);
  if (!cols.includes('email')) sqlDb.run("ALTER TABLE people ADD COLUMN email TEXT DEFAULT ''");
  if (!cols.includes('google_sub')) sqlDb.run("ALTER TABLE people ADD COLUMN google_sub TEXT DEFAULT ''");
  if (!cols.includes('avatar_url')) sqlDb.run("ALTER TABLE people ADD COLUMN avatar_url TEXT DEFAULT ''");
  if (!cols.includes('active_session_token')) sqlDb.run("ALTER TABLE people ADD COLUMN active_session_token TEXT DEFAULT ''");

  const msgCols = (await all('PRAGMA table_info(messages)')).map((c) => c.name);
  if (!msgCols.includes('msg_type')) sqlDb.run("ALTER TABLE messages ADD COLUMN msg_type TEXT DEFAULT 'text'");

  const reelCols = (await all('PRAGMA table_info(reels)')).map((c) => c.name);
  if (!reelCols.includes('cover_filename')) sqlDb.run("ALTER TABLE reels ADD COLUMN cover_filename TEXT DEFAULT ''");
  if (!reelCols.includes('cover_data')) sqlDb.run("ALTER TABLE reels ADD COLUMN cover_data TEXT DEFAULT ''");
  if (!reelCols.includes('thumbnail_url')) sqlDb.run("ALTER TABLE reels ADD COLUMN thumbnail_url TEXT DEFAULT ''");

  const inspoCols = (await all('PRAGMA table_info(inspos)')).map((c) => c.name);
  if (!inspoCols.includes('image_data')) sqlDb.run("ALTER TABLE inspos ADD COLUMN image_data TEXT DEFAULT ''");
}

async function initDb() {
  if (USE_PG) {
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_SSL === 'false' ? false : { rejectUnauthorized: false },
    });
    await initPgSchema();
    console.log('Connected to PostgreSQL database');
  } else {
    const SQL = await initSqlJs();
    if (fs.existsSync(DB_PATH)) {
      const fileBuffer = fs.readFileSync(DB_PATH);
      sqlDb = new SQL.Database(fileBuffer);
    } else {
      sqlDb = new SQL.Database();
    }
    await initSqliteSchema();
    console.log('Using local SQLite database at', DB_PATH);
  }

  const row = await get('SELECT COUNT(*) AS count FROM people');
  if (Number(row?.count || 0) === 0) {
    await run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', ['You (Coordinator)', 'Host', '#7c5dfa']);
    await run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', ['Ananya', 'Bride Side', '#d97706']);
    await run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', ['Rohan', 'Groom Side', '#2563eb']);
    await run('INSERT INTO people (name, role, avatar_color) VALUES (?, ?, ?)', ['Meera', 'Editor', '#ec4899']);
  }

  if (!USE_PG) persist();
}

module.exports = { initDb, all, get, run };
