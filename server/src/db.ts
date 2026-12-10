import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { STATION_IDS } from './types.js';

export type AppDatabase = DatabaseSync;

const DEFAULT_SETTINGS: Record<string, string> = {
  school_name: 'Escola Técnica Estadual',
  event_title: 'Período de Matrículas',
  priority_mode: 'absolute',
  interleave_pref_count: '1',
  interleave_common_count: '1',
  print_mode: 'browser',
  paper_width: '80mm',
  printer_host: '',
  printer_port: '9100',
  admin_pin: '1234',
  staff_pin: '',
  active_day_session_id: '1',
};

const DEFAULT_COUNTERS: Array<{ station: string; name: string }> = [
  { station: 'apm', name: 'Mesa 1' },
  { station: 'apm', name: 'Mesa 2' },
  { station: 'matricula', name: 'Guichê 1' },
  { station: 'matricula', name: 'Guichê 2' },
  { station: 'matricula', name: 'Guichê 3' },
  { station: 'pcd', name: 'Sala Ficha de Saúde 1' },
  { station: 'livros', name: 'Sala de Livros 1' },
  { station: 'livros', name: 'Sala de Livros 2' },
];

export function createDatabase(dbPath: string): AppDatabase {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS counters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      station TEXT NOT NULL CHECK (station IN ('apm', 'matricula', 'pcd', 'livros')),
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day_session_id INTEGER NOT NULL,
      code TEXT NOT NULL,
      type TEXT NOT NULL CHECK (type IN ('common', 'preferential')),
      seq_number INTEGER NOT NULL,
      current_station TEXT CHECK (current_station IN ('apm', 'matricula', 'pcd', 'livros') OR current_station IS NULL),
      status TEXT NOT NULL CHECK (status IN ('waiting', 'calling', 'absent', 'finished')),
      current_counter_id INTEGER REFERENCES counters(id),
      is_integrado INTEGER NOT NULL DEFAULT 0,
      is_pcd INTEGER NOT NULL DEFAULT 0,
      pcd_done INTEGER NOT NULL DEFAULT 0,
      livros_done INTEGER NOT NULL DEFAULT 0,
      student_name TEXT,
      notes TEXT,
      queue_entered_at TEXT NOT NULL,
      called_at TEXT,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_tickets_queue
      ON tickets (day_session_id, current_station, status, queue_entered_at, id);

    CREATE INDEX IF NOT EXISTS idx_tickets_session_code
      ON tickets (day_session_id, code);

    CREATE TABLE IF NOT EXISTS station_interleave_state (
      station TEXT PRIMARY KEY CHECK (station IN ('apm', 'matricula', 'pcd', 'livros')),
      last_type TEXT CHECK (last_type IN ('common', 'preferential') OR last_type IS NULL),
      consecutive_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS call_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      day_session_id INTEGER NOT NULL,
      ticket_id INTEGER NOT NULL REFERENCES tickets(id),
      ticket_code TEXT NOT NULL,
      ticket_type TEXT NOT NULL CHECK (ticket_type IN ('common', 'preferential')),
      station TEXT NOT NULL CHECK (station IN ('apm', 'matricula', 'pcd', 'livros')),
      counter_id INTEGER NOT NULL REFERENCES counters(id),
      counter_name TEXT NOT NULL,
      is_recall INTEGER NOT NULL DEFAULT 0,
      called_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_call_events_session
      ON call_events (day_session_id, id DESC);

    CREATE TABLE IF NOT EXISTS ticket_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES tickets(id),
      action TEXT NOT NULL,
      from_station TEXT,
      to_station TEXT,
      counter_name TEXT,
      metadata TEXT,
      created_at TEXT NOT NULL
    );
  `);

  const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    insertSetting.run(key, value);
  }

  // PIN vindo do ambiente vale na primeira subida e sempre que a variável mudar.
  // Um PIN trocado pelo painel continua valendo enquanto a variável for a mesma.
  const readSetting = db.prepare('SELECT value FROM settings WHERE key = ?');
  const writeSetting = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const [key, envName] of [
    ['admin_pin', 'ADMIN_PIN'],
    ['staff_pin', 'STAFF_PIN'],
  ] as const) {
    const value = (process.env[envName] || '').trim();
    const applied = readSetting.get(`${key}_env`) as { value: string } | undefined;
    if (!value || applied?.value === value) continue;
    writeSetting.run(key, value);
    writeSetting.run(`${key}_env`, value);
  }

  const insertInterleave = db.prepare(
    'INSERT OR IGNORE INTO station_interleave_state (station, last_type, consecutive_count) VALUES (?, NULL, 0)',
  );
  for (const station of STATION_IDS) {
    insertInterleave.run(station);
  }

  const countRow = db.prepare('SELECT COUNT(*) as total FROM counters').get() as { total: number };
  if (countRow.total === 0) {
    const insertCounter = db.prepare('INSERT INTO counters (station, name, active) VALUES (?, ?, 1)');
    for (const c of DEFAULT_COUNTERS) {
      insertCounter.run(c.station, c.name);
    }
  }

  return db;
}
