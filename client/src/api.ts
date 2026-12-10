import type {
  AdminDashboardState,
  CallEvent,
  Counter,
  PaperWidth,
  PrintMode,
  PriorityMode,
  PublicSettings,
  PublicState,
  PrintResult,
  ReceiptData,
  StationId,
  Ticket,
  TicketType,
} from './types';

const ADMIN_TOKEN_KEY = 'senhas_admin_token';

export function getStoredAdminToken(): string {
  return sessionStorage.getItem(ADMIN_TOKEN_KEY) || '';
}

export function setStoredAdminToken(token: string): void {
  if (token) {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
  } else {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  }
}

const STAFF_TOKEN_KEY = 'senhas_staff_token';
export const STAFF_LOGOUT_EVENT = 'senhas:staff-logout';

export function getStoredStaffToken(): string {
  return localStorage.getItem(STAFF_TOKEN_KEY) || '';
}

export function setStoredStaffToken(token: string): void {
  if (token) {
    localStorage.setItem(STAFF_TOKEN_KEY, token);
  } else {
    localStorage.removeItem(STAFF_TOKEN_KEY);
  }
}

async function request<T>(
  url: string,
  options: RequestInit = {},
  auth: boolean | 'staff' = false,
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (auth) {
    const token = auth === 'staff' ? getStoredStaffToken() : getStoredAdminToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(url, { ...options, headers });
  if (!response.ok) {
    // Sessão da equipe vencida: volta para a tela de PIN.
    if (auth === 'staff' && response.status === 401) {
      setStoredStaffToken('');
      window.dispatchEvent(new Event(STAFF_LOGOUT_EVENT));
    }
    let message = `Erro HTTP ${response.status}`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // ignore json parse failure
    }
    const error = new Error(message) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }

  return (await response.json()) as T;
}

export const api = {
  getState: () => request<PublicState>('/api/state'),

  issueTicket: (type: TicketType) =>
    request<{ ticket: Ticket; printResult: PrintResult }>('/api/tickets', {
      method: 'POST',
      body: JSON.stringify({ type }),
    }),

  staffLogin: (pin: string) =>
    request<{ token: string }>('/api/staff/login', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  staffLogout: () =>
    request<{ ok: boolean }>('/api/staff/logout', { method: 'POST' }, 'staff').finally(() => {
      setStoredStaffToken('');
    }),

  getStaffState: () => request<PublicState>('/api/staff/state', {}, 'staff'),

  callNext: (station: StationId, counterId: number) =>
    request<{ empty: boolean; ticket: Ticket | null; callEvent: CallEvent | null }>(
      `/api/stations/${station}/call-next`,
      {
        method: 'POST',
        body: JSON.stringify({ counterId }),
      },
      'staff',
    ),

  recallTicket: (ticketId: number) =>
    request<{ ticket: Ticket; callEvent: CallEvent }>(
      `/api/tickets/${ticketId}/recall`,
      { method: 'POST' },
      'staff',
    ),

  completeTicket: (
    ticketId: number,
    payload: {
      isIntegrado?: boolean;
      isPcd?: boolean;
      studentName?: string;
      notes?: string;
      missingDocs?: boolean;
    },
  ) =>
    request<{ ticket: Ticket }>(
      `/api/tickets/${ticketId}/complete`,
      { method: 'POST', body: JSON.stringify(payload) },
      'staff',
    ),

  markAbsent: (ticketId: number) =>
    request<{ ticket: Ticket }>(`/api/tickets/${ticketId}/absent`, { method: 'POST' }, 'staff'),

  requeueAbsent: (ticketId: number, asAdmin = false) =>
    request<{ ticket: Ticket }>(
      `/api/tickets/${ticketId}/requeue`,
      { method: 'POST' },
      asAdmin ? true : 'staff',
    ),

  adminLogin: (pin: string) =>
    request<{ token: string }>('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ pin }),
    }),

  adminLogout: () =>
    request<{ ok: boolean }>('/api/admin/logout', { method: 'POST' }, true).finally(() => {
      setStoredAdminToken('');
    }),

  getAdminDashboard: () => request<AdminDashboardState>('/api/admin/dashboard', {}, true),

  updateSettings: (settings: {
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
  }) =>
    request<{ settings: PublicSettings }>(
      '/api/admin/settings',
      {
        method: 'PUT',
        body: JSON.stringify(settings),
      },
      true,
    ),

  createCounter: (station: StationId, name: string) =>
    request<{ counter: Counter }>(
      '/api/admin/counters',
      {
        method: 'POST',
        body: JSON.stringify({ station, name }),
      },
      true,
    ),

  updateCounter: (id: number, payload: { name?: string; active?: boolean }) =>
    request<{ counter: Counter }>(
      `/api/admin/counters/${id}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      },
      true,
    ),

  deleteCounter: (id: number) =>
    request<{ deleted: boolean; deactivated: boolean }>(
      `/api/admin/counters/${id}`,
      { method: 'DELETE' },
      true,
    ),

  printTest: () =>
    request<{ mode: PrintMode; ok: boolean; error?: string; sample: ReceiptData }>(
      '/api/admin/print-test',
      { method: 'POST' },
      true,
    ),

  downloadCsv: async () => {
    const token = getStoredAdminToken();
    const res = await fetch('/api/admin/export-csv', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      throw new Error('Não foi possível exportar o CSV.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `senhas-matricula-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  resetDay: (confirm: string) =>
    request<{ settings: PublicSettings }>(
      '/api/admin/reset-day',
      {
        method: 'POST',
        body: JSON.stringify({ confirm }),
      },
      true,
    ),
};
