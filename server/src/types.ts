export type StationId = 'apm' | 'matricula' | 'pcd' | 'livros';

export type TicketType = 'common' | 'preferential';

export type TicketStatus = 'waiting' | 'calling' | 'absent' | 'finished';

export type PriorityMode = 'absolute' | 'interleaved';

export type PrintMode = 'browser' | 'network_escpos' | 'none';

export type PaperWidth = '80mm' | '58mm';

export interface StationMeta {
  id: StationId;
  name: string;
  shortName: string;
  description: string;
  color: string;
}

export const STATION_IDS: StationId[] = ['apm', 'matricula', 'pcd', 'livros'];

export const STATIONS_META: Record<StationId, StationMeta> = {
  apm: {
    id: 'apm',
    name: 'APM e Conferência de Documentos',
    shortName: 'APM / Docs',
    description: 'Conferência inicial de documentos e contribuição da APM',
    color: '#2563EB',
  },
  matricula: {
    id: 'matricula',
    name: 'Matrícula',
    shortName: 'Matrícula',
    description: 'Efetivação da matrícula e encaminhamentos',
    color: '#059669',
  },
  pcd: {
    id: 'pcd',
    name: 'Estação PCD (Ficha de Saúde)',
    shortName: 'PCD / Saúde',
    description: 'Ambiente exclusivo para preenchimento da ficha de saúde',
    color: '#7C3AED',
  },
  livros: {
    id: 'livros',
    name: 'Entrega de Livros',
    shortName: 'Entrega de Livros',
    description: 'Entrega de livros didáticos para cursos integrados',
    color: '#0891B2',
  },
};

export interface PublicSettings {
  school_name: string;
  event_title: string;
  priority_mode: PriorityMode;
  interleave_pref_count: number;
  interleave_common_count: number;
  print_mode: PrintMode;
  paper_width: PaperWidth;
  printer_host: string;
  printer_port: number;
  active_day_session_id: number;
}

export interface Counter {
  id: number;
  station: StationId;
  name: string;
  active: boolean;
}

export interface Ticket {
  id: number;
  day_session_id: number;
  code: string;
  type: TicketType;
  seq_number: number;
  current_station: StationId | null;
  status: TicketStatus;
  current_counter_id: number | null;
  is_integrado: boolean;
  is_pcd: boolean;
  pcd_done: boolean;
  livros_done: boolean;
  student_name: string | null;
  notes: string | null;
  queue_entered_at: string;
  called_at: string | null;
  created_at: string;
  finished_at: string | null;
  /** Só na lista do admin: encerrada na APM por falta de documento. */
  missing_docs?: boolean;
}

export interface CallEvent {
  id: number;
  day_session_id: number;
  ticket_id: number;
  ticket_code: string;
  ticket_type: TicketType;
  station: StationId;
  counter_id: number;
  counter_name: string;
  is_recall: boolean;
  called_at: string;
}

export interface InterleaveState {
  station: StationId;
  last_type: TicketType | null;
  consecutive_count: number;
}

export interface DayStats {
  totalIssued: number;
  totalCommon: number;
  totalPreferential: number;
  waitingTotal: number;
  callingTotal: number;
  absentTotal: number;
  finishedTotal: number;
  waitingByStation: Record<StationId, { common: number; preferential: number; total: number }>;
}

export interface PublicState {
  settings: PublicSettings;
  stations: StationMeta[];
  counters: Counter[];
  latestCall: CallEvent | null;
  recentCalls: CallEvent[];
  queues: Record<StationId, Ticket[]>;
  activeCalls: Record<number, Ticket>;
  absentByStation: Record<StationId, Ticket[]>;
  stats: DayStats;
}

export interface AdminDashboardState extends PublicState {
  allCounters: Counter[];
  tickets: Ticket[];
  networkUrls: string[];
}

export interface PrintResult {
  attempted: boolean;
  ok: boolean;
  mode: PrintMode;
  error?: string;
}
