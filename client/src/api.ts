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

async function request<T>(url: string, options: RequestInit = {}, useAdmin = false): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (useAdmin) {
    const token = getStoredAdminToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(url, { ...options, headers });
  if (!response.ok) {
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

  callNext: (station: StationId, counterId: number) =>
    request<{ empty: boolean; ticket: Ticket | null; callEvent: CallEvent | null }>(
      `/api/stations/${station}/call-next`,
      {
        method: 'POST',
        body: JSON.stringify({ counterId }),
      },
    ),

  recallTicket: (ticketId: number) =>
    request<{ ticket: Ticket; callEvent: CallEvent }>(`/api/tickets/${ticketId}/recall`, {
      method: 'POST',
    }),

  completeTicket: (
    ticketId: number,
    payload: {
      isIntegrado?: boolean;
      isPcd?: boolean;
      studentName?: string;
      notes?: string;
    },
  ) =>
    request<{ ticket: Ticket }>(`/api/tickets/${ticketId}/complete`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  markAbsent: (ticketId: number) =>
    request<{ ticket: Ticket }>(`/api/tickets/${ticketId}/absent`, {
      method: 'POST',
    }),

  requeueAbsent: (ticketId: number) =>
    request<{ ticket: Ticket }>(`/api/tickets/${ticketId}/requeue`, {
      method: 'POST',
    }),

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
