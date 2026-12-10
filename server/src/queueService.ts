import os from 'node:os';
import type { AppDatabase } from './db.js';
import { formatDateTime } from './printer.js';
import {
  STATION_IDS,
  STATIONS_META,
  type AdminDashboardState,
  type CallEvent,
  type Counter,
  type DayStats,
  type InterleaveState,
  type PaperWidth,
  type PrintMode,
  type PriorityMode,
  type PublicSettings,
  type PublicState,
  type StationId,
  type Ticket,
  type TicketStatus,
  type TicketType,
} from './types.js';

export class AppError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
  }
}

interface TicketRow {
  id: number;
  day_session_id: number;
  code: string;
  type: TicketType;
  seq_number: number;
  current_station: StationId | null;
  status: TicketStatus;
  current_counter_id: number | null;
  is_integrado: number;
  is_pcd: number;
  pcd_done: number;
  livros_done: number;
  student_name: string | null;
  notes: string | null;
  queue_entered_at: string;
  called_at: string | null;
  created_at: string;
  finished_at: string | null;
}

interface CounterRow {
  id: number;
  station: StationId;
  name: string;
  active: number;
}

interface CallEventRow {
  id: number;
  day_session_id: number;
  ticket_id: number;
  ticket_code: string;
  ticket_type: TicketType;
  station: StationId;
  counter_id: number;
  counter_name: string;
  is_recall: number;
  called_at: string;
}

interface InterleaveRow {
  station: StationId;
  last_type: TicketType | null;
  consecutive_count: number;
}

function mapTicket(row: TicketRow): Ticket {
  return {
    id: row.id,
    day_session_id: row.day_session_id,
    code: row.code,
    type: row.type,
    seq_number: row.seq_number,
    current_station: row.current_station,
    status: row.status,
    current_counter_id: row.current_counter_id,
    is_integrado: Boolean(row.is_integrado),
    is_pcd: Boolean(row.is_pcd),
    pcd_done: Boolean(row.pcd_done),
    livros_done: Boolean(row.livros_done),
    student_name: row.student_name,
    notes: row.notes,
    queue_entered_at: row.queue_entered_at,
    called_at: row.called_at,
    created_at: row.created_at,
    finished_at: row.finished_at,
  };
}

function mapCounter(row: CounterRow): Counter {
  return {
    id: row.id,
    station: row.station,
    name: row.name,
    active: Boolean(row.active),
  };
}

function mapCallEvent(row: CallEventRow): CallEvent {
  return {
    id: row.id,
    day_session_id: row.day_session_id,
    ticket_id: row.ticket_id,
    ticket_code: row.ticket_code,
    ticket_type: row.ticket_type,
    station: row.station,
    counter_id: row.counter_id,
    counter_name: row.counter_name,
    is_recall: Boolean(row.is_recall),
    called_at: row.called_at,
  };
}

function asText(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new AppError(`${label} deve ser um texto.`);
  }
  return value.trim();
}

function asPin(value: unknown): string {
  const pin = asText(value, 'O PIN');
  if (pin && (pin.length < 4 || pin.length > 20)) {
    throw new AppError('O PIN deve ter entre 4 e 20 caracteres.');
  }
  return pin;
}

// Dados pessoais (nome, observações, PCD) não saem nas telas abertas (TV, totem, início).
function redactTicket(ticket: Ticket): Ticket {
  return { ...ticket, student_name: null, notes: null, is_pcd: false, pcd_done: false };
}

export function isValidStation(value: string): value is StationId {
  return (STATION_IDS as string[]).includes(value);
}

export function pickNextInterleavedType(
  hasPreferential: boolean,
  hasCommon: boolean,
  priorityMode: PriorityMode,
  prefQuota: number,
  commonQuota: number,
  state: InterleaveState,
): { chosenType: TicketType; nextState: InterleaveState } | null {
  if (!hasPreferential && !hasCommon) {
    return null;
  }

  let chosenType: TicketType;

  if (!hasPreferential) {
    chosenType = 'common';
  } else if (!hasCommon) {
    chosenType = 'preferential';
  } else if (priorityMode === 'absolute') {
    chosenType = 'preferential';
  } else {
    const pQuota = Math.max(1, prefQuota);
    const cQuota = Math.max(1, commonQuota);
    if (state.last_type === null) {
      chosenType = 'preferential';
    } else if (state.last_type === 'preferential') {
      chosenType = state.consecutive_count < pQuota ? 'preferential' : 'common';
    } else {
      chosenType = state.consecutive_count < cQuota ? 'common' : 'preferential';
    }
  }

  const nextCount = state.last_type === chosenType ? state.consecutive_count + 1 : 1;
  return {
    chosenType,
    nextState: {
      station: state.station,
      last_type: chosenType,
      consecutive_count: nextCount,
    },
  };
}

export function sortQueueForStation(
  waitingTickets: Ticket[],
  settings: Pick<PublicSettings, 'priority_mode' | 'interleave_pref_count' | 'interleave_common_count'>,
  interleaveState: InterleaveState,
): Ticket[] {
  const prefQueue = waitingTickets.filter((t) => t.type === 'preferential');
  const commonQueue = waitingTickets.filter((t) => t.type === 'common');

  const ordered: Ticket[] = [];
  let pIdx = 0;
  let cIdx = 0;
  let simState: InterleaveState = { ...interleaveState };

  while (pIdx < prefQueue.length || cIdx < commonQueue.length) {
    const decision = pickNextInterleavedType(
      pIdx < prefQueue.length,
      cIdx < commonQueue.length,
      settings.priority_mode,
      settings.interleave_pref_count,
      settings.interleave_common_count,
      simState,
    );
    if (!decision) break;
    simState = decision.nextState;
    if (decision.chosenType === 'preferential') {
      ordered.push(prefQueue[pIdx++]);
    } else {
      ordered.push(commonQueue[cIdx++]);
    }
  }

  return ordered;
}

export interface UpdateSettingsInput {
  school_name?: string;
  event_title?: string;
  priority_mode?: PriorityMode;
  interleave_pref_count?: number;
  interleave_common_count?: number;
  print_mode?: PrintMode;
  paper_width?: PaperWidth;
  printer_host?: string;
  printer_port?: number;
  admin_pin?: string;
  staff_pin?: string;
}

export interface CompleteTicketInput {
  isIntegrado?: boolean;
  isPcd?: boolean;
  studentName?: string;
  notes?: string;
  /** Só na APM: encerra a senha; o aluno retira outra quando voltar. */
  missingDocs?: boolean;
}

export class QueueService {
  private db: AppDatabase;

  constructor(db: AppDatabase) {
    this.db = db;
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // ignore rollback failure
      }
      throw error;
    }
  }

  private readSettingsMap(): Record<string, string> {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{
      key: string;
      value: string;
    }>;
    const map: Record<string, string> = {};
    for (const row of rows) {
      map[row.key] = row.value;
    }
    return map;
  }

  getSettings(): PublicSettings {
    const map = this.readSettingsMap();
    const priorityMode: PriorityMode =
      map.priority_mode === 'interleaved' ? 'interleaved' : 'absolute';
    const printMode: PrintMode =
      map.print_mode === 'network_escpos' || map.print_mode === 'none'
        ? map.print_mode
        : 'browser';
    const paperWidth: PaperWidth = map.paper_width === '58mm' ? '58mm' : '80mm';

    return {
      school_name: map.school_name || 'Escola Técnica Estadual',
      event_title: map.event_title || 'Período de Matrículas',
      priority_mode: priorityMode,
      interleave_pref_count: Math.max(1, Number.parseInt(map.interleave_pref_count || '1', 10) || 1),
      interleave_common_count: Math.max(
        1,
        Number.parseInt(map.interleave_common_count || '1', 10) || 1,
      ),
      print_mode: printMode,
      paper_width: paperWidth,
      printer_host: map.printer_host || '',
      printer_port: Math.max(1, Number.parseInt(map.printer_port || '9100', 10) || 9100),
      active_day_session_id: Math.max(
        1,
        Number.parseInt(map.active_day_session_id || '1', 10) || 1,
      ),
    };
  }

  verifyAdminPin(pin: string): boolean {
    const map = this.readSettingsMap();
    const stored = map.admin_pin || '1234';
    return pin.trim() === stored;
  }

  /** O PIN do admin também abre as estações. */
  verifyStaffPin(pin: string): boolean {
    const staffPin = this.readSettingsMap().staff_pin;
    return (Boolean(staffPin) && pin.trim() === staffPin) || this.verifyAdminPin(pin);
  }

  updateSettings(input: UpdateSettingsInput): PublicSettings {
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );

    this.runInTransaction(() => {
      if (input.school_name !== undefined) {
        const val = asText(input.school_name, 'O nome da escola');
        if (!val) throw new AppError('Nome da escola não pode ser vazio.');
        upsert.run('school_name', val.slice(0, 100));
      }
      if (input.event_title !== undefined) {
        const val = asText(input.event_title, 'O título do evento');
        if (!val) throw new AppError('Título do evento não pode ser vazio.');
        upsert.run('event_title', val.slice(0, 100));
      }
      if (input.priority_mode !== undefined) {
        if (input.priority_mode !== 'absolute' && input.priority_mode !== 'interleaved') {
          throw new AppError('Modo de prioridade inválido.');
        }
        upsert.run('priority_mode', input.priority_mode);
      }
      if (input.interleave_pref_count !== undefined) {
        const n = Number(input.interleave_pref_count);
        if (!Number.isInteger(n) || n < 1 || n > 20) {
          throw new AppError('Quantidade de preferenciais na intercalação deve ser entre 1 e 20.');
        }
        upsert.run('interleave_pref_count', String(n));
      }
      if (input.interleave_common_count !== undefined) {
        const n = Number(input.interleave_common_count);
        if (!Number.isInteger(n) || n < 1 || n > 20) {
          throw new AppError('Quantidade de comuns na intercalação deve ser entre 1 e 20.');
        }
        upsert.run('interleave_common_count', String(n));
      }
      if (input.print_mode !== undefined) {
        if (
          input.print_mode !== 'browser' &&
          input.print_mode !== 'network_escpos' &&
          input.print_mode !== 'none'
        ) {
          throw new AppError('Modo de impressão inválido.');
        }
        upsert.run('print_mode', input.print_mode);
      }
      if (input.paper_width !== undefined) {
        if (input.paper_width !== '80mm' && input.paper_width !== '58mm') {
          throw new AppError('Largura do papel inválida.');
        }
        upsert.run('paper_width', input.paper_width);
      }
      if (input.printer_host !== undefined) {
        upsert.run('printer_host', asText(input.printer_host, 'O IP da impressora').slice(0, 120));
      }
      if (input.printer_port !== undefined) {
        const port = Number(input.printer_port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          throw new AppError('Porta da impressora deve ser entre 1 e 65535.');
        }
        upsert.run('printer_port', String(port));
      }
      for (const key of ['admin_pin', 'staff_pin'] as const) {
        if (input[key] === undefined) continue;
        const pin = asPin(input[key]);
        if (pin) upsert.run(key, pin);
      }
    });

    return this.getSettings();
  }

  listCounters(includeInactive = false): Counter[] {
    const sql = includeInactive
      ? 'SELECT id, station, name, active FROM counters ORDER BY station, id'
      : 'SELECT id, station, name, active FROM counters WHERE active = 1 ORDER BY station, id';
    const rows = this.db.prepare(sql).all() as unknown as CounterRow[];
    return rows.map(mapCounter);
  }

  createCounter(station: StationId, name: string): Counter {
    if (!isValidStation(station)) {
      throw new AppError('Estação inválida.');
    }
    const cleanName = name.trim();
    if (!cleanName) {
      throw new AppError('Nome do guichê/sala é obrigatório.');
    }
    const result = this.db
      .prepare('INSERT INTO counters (station, name, active) VALUES (?, ?, 1)')
      .run(station, cleanName.slice(0, 60));
    const row = this.db
      .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
      .get(Number(result.lastInsertRowid)) as unknown as CounterRow;
    return mapCounter(row);
  }

  updateCounter(id: number, input: { name?: string; active?: boolean }): Counter {
    const existing = this.db
      .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
      .get(id) as unknown as CounterRow | undefined;
    if (!existing) {
      throw new AppError('Guichê não encontrado.', 404);
    }

    const nextName = input.name !== undefined ? asText(input.name, 'O nome do guichê') : existing.name;
    if (!nextName) {
      throw new AppError('Nome do guichê não pode ser vazio.');
    }
    const nextActive = input.active !== undefined ? (input.active ? 1 : 0) : existing.active;

    if (nextActive === 0) {
      const calling = this.db
        .prepare("SELECT id FROM tickets WHERE current_counter_id = ? AND status = 'calling'")
        .get(id);
      if (calling) {
        throw new AppError(
          'Não é possível desativar um guichê que está com uma senha em atendimento.',
          409,
        );
      }
    }

    this.db
      .prepare('UPDATE counters SET name = ?, active = ? WHERE id = ?')
      .run(nextName.slice(0, 60), nextActive, id);

    const updated = this.db
      .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
      .get(id) as unknown as CounterRow;
    return mapCounter(updated);
  }

  deleteCounter(id: number): { deleted: boolean; deactivated: boolean } {
    const existing = this.db
      .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
      .get(id) as unknown as CounterRow | undefined;
    if (!existing) {
      throw new AppError('Guichê não encontrado.', 404);
    }

    const calling = this.db
      .prepare("SELECT id FROM tickets WHERE current_counter_id = ? AND status = 'calling'")
      .get(id);
    if (calling) {
      throw new AppError('Este guichê está atendendo uma senha no momento.', 409);
    }

    const usedInTickets = this.db
      .prepare('SELECT COUNT(*) as total FROM tickets WHERE current_counter_id = ?')
      .get(id) as { total: number };
    const usedInCalls = this.db
      .prepare('SELECT COUNT(*) as total FROM call_events WHERE counter_id = ?')
      .get(id) as { total: number };

    if (usedInTickets.total > 0 || usedInCalls.total > 0) {
      this.db.prepare('UPDATE counters SET active = 0 WHERE id = ?').run(id);
      return { deleted: false, deactivated: true };
    }

    this.db.prepare('DELETE FROM counters WHERE id = ?').run(id);
    return { deleted: true, deactivated: false };
  }

  issueTicket(type: TicketType): Ticket {
    if (type !== 'common' && type !== 'preferential') {
      throw new AppError('Tipo de senha inválido. Use common ou preferential.');
    }

    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const sessionId = settings.active_day_session_id;
      const now = new Date().toISOString();

      const maxRow = this.db
        .prepare(
          'SELECT COALESCE(MAX(seq_number), 0) as max_seq FROM tickets WHERE day_session_id = ? AND type = ?',
        )
        .get(sessionId, type) as { max_seq: number };

      const seq = maxRow.max_seq + 1;
      const prefix = type === 'preferential' ? 'P' : 'C';
      const code = `${prefix}-${String(seq).padStart(3, '0')}`;

      const insertResult = this.db
        .prepare(
          `INSERT INTO tickets (
            day_session_id, code, type, seq_number, current_station, status,
            current_counter_id, is_integrado, is_pcd, pcd_done, livros_done,
            queue_entered_at, created_at
          ) VALUES (?, ?, ?, ?, 'apm', 'waiting', NULL, 0, 0, 0, 0, ?, ?)`,
        )
        .run(sessionId, code, type, seq, now, now);

      const ticketId = Number(insertResult.lastInsertRowid);

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, metadata, created_at)
           VALUES (?, 'issued', NULL, 'apm', ?, ?)`,
        )
        .run(ticketId, JSON.stringify({ type, code }), now);

      const row = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(ticketId) as unknown as TicketRow;
      return mapTicket(row);
    });
  }

  callNext(
    station: StationId,
    counterId: number,
  ): { ticket: Ticket; callEvent: CallEvent } | null {
    if (!isValidStation(station)) {
      throw new AppError('Estação inválida.');
    }
    if (!Number.isInteger(counterId) || counterId <= 0) {
      throw new AppError('Guichê inválido.');
    }

    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const sessionId = settings.active_day_session_id;

      const counter = this.db
        .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
        .get(counterId) as unknown as CounterRow | undefined;
      if (!counter || !counter.active) {
        throw new AppError('Guichê não encontrado ou inativo.', 404);
      }
      if (counter.station !== station) {
        throw new AppError('Este guichê não pertence à estação selecionada.', 400);
      }

      const busy = this.db
        .prepare(
          "SELECT id, code FROM tickets WHERE day_session_id = ? AND current_counter_id = ? AND status = 'calling'",
        )
        .get(sessionId, counterId) as { id: number; code: string } | undefined;
      if (busy) {
        throw new AppError(
          `Este guichê já possui a senha ${busy.code} em atendimento. Conclua ou marque como ausente antes de chamar a próxima.`,
          409,
        );
      }

      const nextPref = this.db
        .prepare(
          `SELECT * FROM tickets
           WHERE day_session_id = ? AND current_station = ? AND status = 'waiting' AND type = 'preferential'
           ORDER BY queue_entered_at ASC, id ASC
           LIMIT 1`,
        )
        .get(sessionId, station) as unknown as TicketRow | undefined;

      const nextCommon = this.db
        .prepare(
          `SELECT * FROM tickets
           WHERE day_session_id = ? AND current_station = ? AND status = 'waiting' AND type = 'common'
           ORDER BY queue_entered_at ASC, id ASC
           LIMIT 1`,
        )
        .get(sessionId, station) as unknown as TicketRow | undefined;

      const stateRow = this.db
        .prepare(
          'SELECT station, last_type, consecutive_count FROM station_interleave_state WHERE station = ?',
        )
        .get(station) as unknown as InterleaveRow;

      const decision = pickNextInterleavedType(
        Boolean(nextPref),
        Boolean(nextCommon),
        settings.priority_mode,
        settings.interleave_pref_count,
        settings.interleave_common_count,
        stateRow,
      );

      if (!decision) {
        return null;
      }

      const chosenRow = (decision.chosenType === 'preferential' ? nextPref : nextCommon)!;
      const now = new Date().toISOString();

      this.db
        .prepare(
          'UPDATE station_interleave_state SET last_type = ?, consecutive_count = ? WHERE station = ?',
        )
        .run(decision.nextState.last_type, decision.nextState.consecutive_count, station);

      this.db
        .prepare(
          "UPDATE tickets SET status = 'calling', current_counter_id = ?, called_at = ? WHERE id = ?",
        )
        .run(counterId, now, chosenRow.id);

      const callInsert = this.db
        .prepare(
          `INSERT INTO call_events (
            day_session_id, ticket_id, ticket_code, ticket_type, station,
            counter_id, counter_name, is_recall, called_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        )
        .run(
          sessionId,
          chosenRow.id,
          chosenRow.code,
          chosenRow.type,
          station,
          counter.id,
          counter.name,
          now,
        );

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, counter_name, created_at)
           VALUES (?, 'called', ?, ?, ?, ?)`,
        )
        .run(chosenRow.id, station, station, counter.name, now);

      const updatedTicket = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(chosenRow.id) as unknown as TicketRow;
      const callRow = this.db
        .prepare('SELECT * FROM call_events WHERE id = ?')
        .get(Number(callInsert.lastInsertRowid)) as unknown as CallEventRow;

      return {
        ticket: mapTicket(updatedTicket),
        callEvent: mapCallEvent(callRow),
      };
    });
  }

  recallTicket(ticketId: number): { ticket: Ticket; callEvent: CallEvent } {
    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const row = this.db
        .prepare('SELECT * FROM tickets WHERE id = ? AND day_session_id = ?')
        .get(ticketId, settings.active_day_session_id) as unknown as TicketRow | undefined;

      if (!row) {
        throw new AppError('Senha não encontrada na sessão ativa.', 404);
      }
      if (row.status !== 'calling' || !row.current_station || !row.current_counter_id) {
        throw new AppError('Apenas senhas atualmente em atendimento podem ser rechamadas.', 409);
      }

      const counter = this.db
        .prepare('SELECT id, station, name, active FROM counters WHERE id = ?')
        .get(row.current_counter_id) as unknown as CounterRow | undefined;
      if (!counter) {
        throw new AppError('Guichê não encontrado.', 404);
      }

      const now = new Date().toISOString();
      this.db.prepare('UPDATE tickets SET called_at = ? WHERE id = ?').run(now, ticketId);

      const callInsert = this.db
        .prepare(
          `INSERT INTO call_events (
            day_session_id, ticket_id, ticket_code, ticket_type, station,
            counter_id, counter_name, is_recall, called_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .run(
          row.day_session_id,
          row.id,
          row.code,
          row.type,
          row.current_station,
          counter.id,
          counter.name,
          now,
        );

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, counter_name, created_at)
           VALUES (?, 'recalled', ?, ?, ?, ?)`,
        )
        .run(row.id, row.current_station, row.current_station, counter.name, now);

      const updatedTicket = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(ticketId) as unknown as TicketRow;
      const callRow = this.db
        .prepare('SELECT * FROM call_events WHERE id = ?')
        .get(Number(callInsert.lastInsertRowid)) as unknown as CallEventRow;

      return {
        ticket: mapTicket(updatedTicket),
        callEvent: mapCallEvent(callRow),
      };
    });
  }

  completeTicket(ticketId: number, input: CompleteTicketInput = {}): Ticket {
    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const row = this.db
        .prepare('SELECT * FROM tickets WHERE id = ? AND day_session_id = ?')
        .get(ticketId, settings.active_day_session_id) as unknown as TicketRow | undefined;

      if (!row) {
        throw new AppError('Senha não encontrada na sessão ativa.', 404);
      }
      if (row.status !== 'calling' || !row.current_station) {
        throw new AppError('Esta senha não está em atendimento no momento.', 409);
      }

      const fromStation = row.current_station;
      const missingDocs = input.missingDocs === true;
      if (missingDocs && fromStation !== 'apm') {
        throw new AppError('Só é possível encerrar por falta de documento na APM.', 409);
      }
      const isIntegrado =
        input.isIntegrado !== undefined ? Boolean(input.isIntegrado) : Boolean(row.is_integrado);
      const isPcd = input.isPcd !== undefined ? Boolean(input.isPcd) : Boolean(row.is_pcd);
      const studentName =
        input.studentName !== undefined
          ? asText(input.studentName, 'O nome do aluno').slice(0, 120) || null
          : row.student_name;
      const notes =
        input.notes !== undefined
          ? asText(input.notes, 'A observação').slice(0, 500) || null
          : row.notes;

      let pcdDone = Boolean(row.pcd_done);
      let livrosDone = Boolean(row.livros_done);
      let nextStation: StationId | null = null;

      if (fromStation === 'apm') {
        nextStation = missingDocs ? null : 'matricula';
      } else if (fromStation === 'matricula') {
        if (isPcd && !pcdDone) {
          nextStation = 'pcd';
        } else if (isIntegrado && !livrosDone) {
          nextStation = 'livros';
        } else {
          nextStation = null;
        }
      } else if (fromStation === 'pcd') {
        pcdDone = true;
        if (isIntegrado && !livrosDone) {
          nextStation = 'livros';
        } else {
          nextStation = null;
        }
      } else if (fromStation === 'livros') {
        livrosDone = true;
        if (isPcd && !pcdDone) {
          nextStation = 'pcd';
        } else {
          nextStation = null;
        }
      }

      const counter = row.current_counter_id
        ? (this.db
            .prepare('SELECT name FROM counters WHERE id = ?')
            .get(row.current_counter_id) as { name: string } | undefined)
        : undefined;

      const now = new Date().toISOString();

      if (nextStation !== null) {
        this.db
          .prepare(
            `UPDATE tickets SET
              current_station = ?,
              status = 'waiting',
              current_counter_id = NULL,
              is_integrado = ?,
              is_pcd = ?,
              pcd_done = ?,
              livros_done = ?,
              student_name = ?,
              notes = ?,
              queue_entered_at = ?
            WHERE id = ?`,
          )
          .run(
            nextStation,
            isIntegrado ? 1 : 0,
            isPcd ? 1 : 0,
            pcdDone ? 1 : 0,
            livrosDone ? 1 : 0,
            studentName,
            notes,
            now,
            ticketId,
          );
      } else {
        this.db
          .prepare(
            `UPDATE tickets SET
              current_station = NULL,
              status = 'finished',
              current_counter_id = NULL,
              is_integrado = ?,
              is_pcd = ?,
              pcd_done = ?,
              livros_done = ?,
              student_name = ?,
              notes = ?,
              finished_at = ?
            WHERE id = ?`,
          )
          .run(
            isIntegrado ? 1 : 0,
            isPcd ? 1 : 0,
            pcdDone ? 1 : 0,
            livrosDone ? 1 : 0,
            studentName,
            notes,
            now,
            ticketId,
          );
      }

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, counter_name, metadata, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          ticketId,
          missingDocs ? 'missing_docs' : nextStation ? 'forwarded' : 'finished',
          fromStation,
          nextStation,
          counter?.name || null,
          JSON.stringify({ isIntegrado, isPcd }),
          now,
        );

      const updated = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(ticketId) as unknown as TicketRow;
      return mapTicket(updated);
    });
  }

  markAbsent(ticketId: number): Ticket {
    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const row = this.db
        .prepare('SELECT * FROM tickets WHERE id = ? AND day_session_id = ?')
        .get(ticketId, settings.active_day_session_id) as unknown as TicketRow | undefined;

      if (!row) {
        throw new AppError('Senha não encontrada na sessão ativa.', 404);
      }
      if (row.status !== 'calling') {
        throw new AppError('Apenas senhas em chamada podem ser marcadas como ausentes.', 409);
      }

      const counter = row.current_counter_id
        ? (this.db
            .prepare('SELECT name FROM counters WHERE id = ?')
            .get(row.current_counter_id) as { name: string } | undefined)
        : undefined;

      const now = new Date().toISOString();
      this.db
        .prepare("UPDATE tickets SET status = 'absent', current_counter_id = NULL WHERE id = ?")
        .run(ticketId);

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, counter_name, created_at)
           VALUES (?, 'absent', ?, ?, ?, ?)`,
        )
        .run(ticketId, row.current_station, row.current_station, counter?.name || null, now);

      const updated = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(ticketId) as unknown as TicketRow;
      return mapTicket(updated);
    });
  }

  requeueAbsent(ticketId: number): Ticket {
    return this.runInTransaction(() => {
      const settings = this.getSettings();
      const row = this.db
        .prepare('SELECT * FROM tickets WHERE id = ? AND day_session_id = ?')
        .get(ticketId, settings.active_day_session_id) as unknown as TicketRow | undefined;

      if (!row) {
        throw new AppError('Senha não encontrada na sessão ativa.', 404);
      }
      if (row.status !== 'absent' || !row.current_station) {
        throw new AppError('Apenas senhas ausentes podem retornar para a fila.', 409);
      }

      const now = new Date().toISOString();
      this.db
        .prepare(
          "UPDATE tickets SET status = 'waiting', current_counter_id = NULL, queue_entered_at = ? WHERE id = ?",
        )
        .run(now, ticketId);

      this.db
        .prepare(
          `INSERT INTO ticket_history (ticket_id, action, from_station, to_station, created_at)
           VALUES (?, 'requeued', ?, ?, ?)`,
        )
        .run(ticketId, row.current_station, row.current_station, now);

      const updated = this.db
        .prepare('SELECT * FROM tickets WHERE id = ?')
        .get(ticketId) as unknown as TicketRow;
      return mapTicket(updated);
    });
  }

  getPublicState(): PublicState {
    const state = this.getStaffState();
    const redactAll = (byStation: Record<StationId, Ticket[]>) =>
      Object.fromEntries(
        STATION_IDS.map((id) => [id, byStation[id].map(redactTicket)]),
      ) as Record<StationId, Ticket[]>;
    return {
      ...state,
      queues: redactAll(state.queues),
      absentByStation: redactAll(state.absentByStation),
      activeCalls: Object.fromEntries(
        Object.entries(state.activeCalls).map(([counter, ticket]) => [counter, redactTicket(ticket)]),
      ),
    };
  }

  getStaffState(): PublicState {
    const settings = this.getSettings();
    const sessionId = settings.active_day_session_id;
    const counters = this.listCounters(false);

    const ticketRows = this.db
      .prepare('SELECT * FROM tickets WHERE day_session_id = ? ORDER BY queue_entered_at ASC, id ASC')
      .all(sessionId) as unknown as TicketRow[];
    const tickets = ticketRows.map(mapTicket);

    const interleaveRows = this.db
      .prepare('SELECT station, last_type, consecutive_count FROM station_interleave_state')
      .all() as unknown as InterleaveRow[];
    const interleaveByStation = new Map<StationId, InterleaveState>();
    for (const r of interleaveRows) {
      interleaveByStation.set(r.station, r);
    }

    const queues: Record<StationId, Ticket[]> = {
      apm: [],
      matricula: [],
      pcd: [],
      livros: [],
    };
    const absentByStation: Record<StationId, Ticket[]> = {
      apm: [],
      matricula: [],
      pcd: [],
      livros: [],
    };
    const activeCalls: Record<number, Ticket> = {};

    const waitingByStation: DayStats['waitingByStation'] = {
      apm: { common: 0, preferential: 0, total: 0 },
      matricula: { common: 0, preferential: 0, total: 0 },
      pcd: { common: 0, preferential: 0, total: 0 },
      livros: { common: 0, preferential: 0, total: 0 },
    };

    let totalCommon = 0;
    let totalPreferential = 0;
    let waitingTotal = 0;
    let callingTotal = 0;
    let absentTotal = 0;
    let finishedTotal = 0;

    for (const ticket of tickets) {
      if (ticket.type === 'common') totalCommon++;
      else totalPreferential++;

      if (ticket.status === 'waiting' && ticket.current_station) {
        waitingTotal++;
        queues[ticket.current_station].push(ticket);
        waitingByStation[ticket.current_station].total++;
        if (ticket.type === 'common') waitingByStation[ticket.current_station].common++;
        else waitingByStation[ticket.current_station].preferential++;
      } else if (ticket.status === 'calling') {
        callingTotal++;
        if (ticket.current_counter_id !== null) {
          activeCalls[ticket.current_counter_id] = ticket;
        }
      } else if (ticket.status === 'absent' && ticket.current_station) {
        absentTotal++;
        absentByStation[ticket.current_station].push(ticket);
      } else if (ticket.status === 'finished') {
        finishedTotal++;
      }
    }

    for (const station of STATION_IDS) {
      const state = interleaveByStation.get(station) || {
        station,
        last_type: null,
        consecutive_count: 0,
      };
      queues[station] = sortQueueForStation(queues[station], settings, state);
    }

    const callRows = this.db
      .prepare('SELECT * FROM call_events WHERE day_session_id = ? ORDER BY id DESC LIMIT 10')
      .all(sessionId) as unknown as CallEventRow[];
    const recentCalls = callRows.map(mapCallEvent);

    return {
      settings,
      stations: STATION_IDS.map((id) => STATIONS_META[id]),
      counters,
      latestCall: recentCalls[0] || null,
      recentCalls,
      queues,
      activeCalls,
      absentByStation,
      stats: {
        totalIssued: tickets.length,
        totalCommon,
        totalPreferential,
        waitingTotal,
        callingTotal,
        absentTotal,
        finishedTotal,
        waitingByStation,
      },
    };
  }

  getAdminDashboard(port = 3000): AdminDashboardState {
    const publicState = this.getStaffState();
    const allCounters = this.listCounters(true);
    const ticketRows = this.db
      .prepare('SELECT * FROM tickets WHERE day_session_id = ? ORDER BY id DESC')
      .all(publicState.settings.active_day_session_id) as unknown as TicketRow[];

    const missing = this.missingDocsIds();

    return {
      ...publicState,
      allCounters,
      tickets: ticketRows.map((r) => ({ ...mapTicket(r), missing_docs: missing.has(r.id) })),
      networkUrls: getLocalNetworkUrls(port),
    };
  }

  private missingDocsIds(): Set<number> {
    const rows = this.db
      .prepare("SELECT ticket_id FROM ticket_history WHERE action = 'missing_docs'")
      .all() as unknown as { ticket_id: number }[];
    return new Set(rows.map((r) => r.ticket_id));
  }

  exportDayCsv(): string {
    const settings = this.getSettings();
    const rows = this.db
      .prepare('SELECT * FROM tickets WHERE day_session_id = ? ORDER BY id ASC')
      .all(settings.active_day_session_id) as unknown as TicketRow[];

    const header = [
      'Codigo',
      'Tipo',
      'Status',
      'Estacao Atual',
      'Curso Integrado',
      'Caso PCD',
      'Nome do Aluno',
      'Observacoes',
      'Emitida em',
      'Ultima Chamada',
      'Finalizada em',
    ];

    const escapeCell = (val: string | null | undefined): string => {
      const str = String(val ?? '');
      if (str.includes(';') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    // Texto digitado que começa com =, +, - ou @ viraria fórmula no Excel.
    const asPlainText = (val: string | null) => (val && /^[=+\-@\t\r]/.test(val) ? `'${val}` : val || '');

    const statusLabel: Record<TicketStatus, string> = {
      waiting: 'Aguardando',
      calling: 'Em atendimento',
      absent: 'Ausente',
      finished: 'Finalizada',
    };

    const lines = [header.join(';')];
    const missing = this.missingDocsIds();
    for (const r of rows) {
      const stationName = r.current_station ? STATIONS_META[r.current_station].name : '-';
      lines.push(
        [
          r.code,
          r.type === 'preferential' ? 'Preferencial' : 'Comum',
          missing.has(r.id) ? 'Falta de documento' : statusLabel[r.status],
          stationName,
          r.is_integrado ? 'Sim' : 'Não',
          r.is_pcd ? 'Sim' : 'Não',
          asPlainText(r.student_name),
          asPlainText(r.notes),
          formatDateTime(r.created_at),
          r.called_at ? formatDateTime(r.called_at) : '',
          r.finished_at ? formatDateTime(r.finished_at) : '',
        ]
          .map(escapeCell)
          .join(';'),
      );
    }

    return `\uFEFF${lines.join('\r\n')}`;
  }

  resetDaySession(): PublicSettings {
    this.runInTransaction(() => {
      const current = this.getSettings().active_day_session_id;
      const next = current + 1;
      this.db
        .prepare(
          "INSERT INTO settings (key, value) VALUES ('active_day_session_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .run(String(next));
      this.db.exec(
        'UPDATE station_interleave_state SET last_type = NULL, consecutive_count = 0',
      );
    });
    return this.getSettings();
  }
}

export function getLocalNetworkUrls(port: number): string[] {
  const urls: string[] = [];
  const interfaces = os.networkInterfaces();
  for (const iface of Object.values(interfaces)) {
    if (!iface) continue;
    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  if (urls.length === 0) {
    urls.push(`http://localhost:${port}`);
  }
  return urls;
}
