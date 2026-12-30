import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const filename = process.env.DATABASE_PATH || path.resolve('data/fieldmap.sqlite');
fs.mkdirSync(path.dirname(filename), { recursive: true });
const db = new DatabaseSync(filename);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    password_salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS user_maps (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    annotations_json TEXT NOT NULL DEFAULT '[]',
    updated_at INTEGER NOT NULL
  );
`);

const statements = {
  userByKey: db.prepare('SELECT id, username, username_key, password_salt, password_hash FROM users WHERE username_key = ?'),
  insertUser: db.prepare('INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'),
  insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'),
  sessionUser: db.prepare('SELECT users.id, users.username, sessions.expires_at FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ?'),
  deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
  readMap: db.prepare('SELECT annotations_json, updated_at FROM user_maps WHERE user_id = ?'),
  writeMap: db.prepare(`INSERT INTO user_maps (user_id, annotations_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET annotations_json = excluded.annotations_json, updated_at = excluded.updated_at`),
  expireSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
};

export const store = {
  findUser(usernameKey) { return statements.userByKey.get(usernameKey); },
  createUser(user) { statements.insertUser.run(user.id, user.username, user.usernameKey, user.salt, user.passwordHash, user.createdAt); },
  createSession(tokenHash, userId, expiresAt, createdAt) { statements.insertSession.run(tokenHash, userId, expiresAt, createdAt); },
  findSession(tokenHash) { return statements.sessionUser.get(tokenHash); },
  deleteSession(tokenHash) { statements.deleteSession.run(tokenHash); },
  readMap(userId) { const row = statements.readMap.get(userId); return row ? { annotations: JSON.parse(row.annotations_json), updatedAt: row.updated_at } : { annotations: [], updatedAt: 0 }; },
  writeMap(userId, annotations, updatedAt) { statements.writeMap.run(userId, JSON.stringify(annotations), updatedAt); },
  cleanExpiredSessions(now) { statements.expireSessions.run(now); }
};
