import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  Download,
  Lock,
  LogOut,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Trash2,
  Users,
} from 'lucide-react';
import { api, getStoredAdminToken, setStoredAdminToken } from '../api';
import { ThermalReceipt } from '../components/ThermalReceipt';
import type {
  AdminDashboardState,
  PaperWidth,
  PrintMode,
  PriorityMode,
  ReceiptData,
  StationId,
  TicketStatus,
} from '../types';

type AdminTab = 'live' | 'priority' | 'printer' | 'counters' | 'system';

export function AdminPage() {
  const [token, setToken] = useState(() => getStoredAdminToken());
  const [pinInput, setPinInput] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);

  const [dashboard, setDashboard] = useState<AdminDashboardState | null>(null);
  const [tab, setTab] = useState<AdminTab>('live');
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Settings form state
  const [schoolName, setSchoolName] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [priorityMode, setPriorityMode] = useState<PriorityMode>('absolute');
  const [prefCount, setPrefCount] = useState(1);
  const [commonCount, setCommonCount] = useState(1);
  const [printMode, setPrintMode] = useState<PrintMode>('browser');
  const [paperWidth, setPaperWidth] = useState<PaperWidth>('80mm');
  const [printerHost, setPrinterHost] = useState('');
  const [printerPort, setPrinterPort] = useState(9100);
  const [newPin, setNewPin] = useState('');
  const [newStaffPin, setNewStaffPin] = useState('');

  // Counters form
  const [newCounterStation, setNewCounterStation] = useState<StationId>('matricula');
  const [newCounterName, setNewCounterName] = useState('');
  const [editingCounterNames, setEditingCounterNames] = useState<Record<number, string>>({});

  // Filters & Reset
  const [statusFilter, setStatusFilter] = useState<TicketStatus | 'all'>('all');
  const [resetConfirm, setResetConfirm] = useState('');
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [testReceipt, setTestReceipt] = useState<ReceiptData | null>(null);

  // syncForm=false na atualização automática, para não apagar o que está sendo digitado.
  const loadDashboard = useCallback(async (syncForm = true) => {
    try {
      const data = await api.getAdminDashboard();
      setDashboard(data);
      if (!syncForm) return;
      setSchoolName(data.settings.school_name);
      setEventTitle(data.settings.event_title);
      setPriorityMode(data.settings.priority_mode);
      setPrefCount(data.settings.interleave_pref_count);
      setCommonCount(data.settings.interleave_common_count);
      setPrintMode(data.settings.print_mode);
      setPaperWidth(data.settings.paper_width);
      setPrinterHost(data.settings.printer_host);
      setPrinterPort(data.settings.printer_port);
      const map: Record<number, string> = {};
      for (const c of data.allCounters) {
        map[c.id] = c.name;
      }
      setEditingCounterNames(map);
    } catch (err) {
      const status = (err as Error & { status?: number }).status;
      if (status === 401) {
        setStoredAdminToken('');
        setToken('');
      }
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    void loadDashboard();
    const timer = window.setInterval(() => {
      void loadDashboard(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [token, loadDashboard]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const res = await api.adminLogin(pinInput);
      setStoredAdminToken(res.token);
      setToken(res.token);
      setPinInput('');
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'PIN inválido.');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await api.adminLogout();
    setToken('');
    setDashboard(null);
  };

  const handleSavePriority = async () => {
    setMessage(null);
    try {
      await api.updateSettings({
        priority_mode: priorityMode,
        interleave_pref_count: prefCount,
        interleave_common_count: commonCount,
      });
      await loadDashboard();
      setMessage({ type: 'ok', text: 'Regra de prioridade atualizada imediatamente.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar.' });
    }
  };

  const handleSavePrinterAndSchool = async () => {
    setMessage(null);
    try {
      await api.updateSettings({
        school_name: schoolName,
        event_title: eventTitle,
        print_mode: printMode,
        paper_width: paperWidth,
        printer_host: printerHost,
        printer_port: printerPort,
        admin_pin: newPin.trim() ? newPin.trim() : undefined,
        staff_pin: newStaffPin.trim() ? newStaffPin.trim() : undefined,
      });
      setNewPin('');
      setNewStaffPin('');
      await loadDashboard();
      setMessage({ type: 'ok', text: 'Configurações da escola e impressora salvas.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao salvar.' });
    }
  };

  const handlePrintTest = async () => {
    setMessage(null);
    try {
      const res = await api.printTest();
      if (res.mode === 'network_escpos') {
        setMessage(
          res.ok
            ? { type: 'ok', text: 'Cupom de teste enviado para a impressora de rede.' }
            : { type: 'err', text: res.error || 'Falha na impressora de rede.' },
        );
      } else {
        setTestReceipt(res.sample);
        window.setTimeout(() => {
          window.print();
        }, 120);
        setMessage({ type: 'ok', text: 'Diálogo de impressão de teste aberto.' });
      }
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro no teste.' });
    }
  };

  const handleAddCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCounterName.trim()) return;
    setMessage(null);
    try {
      await api.createCounter(newCounterStation, newCounterName);
      setNewCounterName('');
      await loadDashboard();
      setMessage({ type: 'ok', text: 'Guichê adicionado.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao criar.' });
    }
  };

  const handleUpdateCounter = async (id: number, payload: { name?: string; active?: boolean }) => {
    setMessage(null);
    try {
      await api.updateCounter(id, payload);
      await loadDashboard();
      setMessage({ type: 'ok', text: 'Guichê atualizado.' });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao atualizar.' });
    }
  };

  const handleDeleteCounter = async (id: number) => {
    setMessage(null);
    try {
      const res = await api.deleteCounter(id);
      await loadDashboard();
      setMessage({
        type: 'ok',
        text: res.deactivated
          ? 'Guichê já tinha histórico e foi desativado.'
          : 'Guichê removido.',
      });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao remover.' });
    }
  };

  const handleResetDay = async () => {
    setMessage(null);
    try {
      await api.resetDay(resetConfirm);
      setResetConfirm('');
      await loadDashboard();
      setMessage({
        type: 'ok',
        text: 'Novo dia iniciado! Numeração reiniciada para C-001 e P-001.',
      });
    } catch (err) {
      setMessage({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao zerar dia.' });
    }
  };

  const interleavedPreview = useMemo(() => {
    const seq: string[] = [];
    for (let cycle = 0; cycle < 2; cycle++) {
      for (let i = 0; i < Math.max(1, prefCount); i++) seq.push('P');
      for (let i = 0; i < Math.max(1, commonCount); i++) seq.push('C');
    }
    return seq.join(' → ');
  }, [prefCount, commonCount]);

  const filteredTickets = useMemo(() => {
    const list = dashboard?.tickets || [];
    if (statusFilter === 'all') return list;
    return list.filter((t) => t.status === statusFilter);
  }, [dashboard?.tickets, statusFilter]);

  if (!token) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
          <div className="flex items-center gap-3 mb-6">
            <div className="p-3 rounded-xl bg-amber-100 text-amber-700">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">Painel Administrativo</h1>
              <p className="text-xs text-slate-500">Informe o PIN de acesso da coordenação</p>
            </div>
          </div>

          <form onSubmit={(e) => void handleLogin(e)} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                PIN Administrativo
              </label>
              <input
                type="password"
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Digite o PIN"
                autoFocus
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {loginError && (
              <p className="text-sm font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={loggingIn || !pinInput.trim()}
              className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold cursor-pointer transition-colors"
            >
              {loggingIn ? 'Entrando...' : 'Entrar no Painel'}
            </button>

            <Link
              to="/"
              className="block text-center text-xs font-semibold text-slate-500 hover:text-slate-800 pt-2"
            >
              Voltar para a tela inicial
            </Link>
          </form>
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="no-print min-h-screen bg-slate-100 text-slate-900 flex flex-col">
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Link
                to="/"
                className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600"
              >
                <ArrowLeft className="w-5 h-5" />
              </Link>
              <div>
                <h1 className="text-xl font-extrabold text-slate-900">Painel Administrativo</h1>
                <p className="text-xs text-slate-500">
                  Sessão do dia #{dashboard?.settings.active_day_session_id || 1} •{' '}
                  {dashboard?.settings.school_name}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadDashboard(false)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                Atualizar
              </button>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-bold text-rose-700 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sair
              </button>
            </div>
          </div>
        </header>

        {/* Tabs */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6">
          <div className="max-w-7xl mx-auto flex gap-2 overflow-x-auto">
            {[
              { id: 'live', label: 'Ao Vivo', icon: Activity },
              { id: 'priority', label: 'Regra de Prioridade', icon: Sliders },
              { id: 'printer', label: 'Escola & Impressora', icon: Printer },
              { id: 'counters', label: 'Guichês / Salas', icon: Users },
              { id: 'system', label: 'Rede, CSV & Novo Dia', icon: Download },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id as AdminTab);
                    setMessage(null);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-3.5 text-sm font-bold border-b-2 whitespace-nowrap cursor-pointer transition-colors ${
                    active
                      ? 'border-blue-600 text-blue-700'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
          {message && (
            <div
              className={`rounded-xl px-4 py-3 text-sm font-semibold border ${
                message.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {message.text}
            </div>
          )}

          {tab === 'live' && dashboard && (
            <div className="space-y-6">
              {/* KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-bold uppercase text-slate-500">Senhas Emitidas</p>
                  <p className="text-3xl font-black tabular-nums mt-1">
                    {dashboard.stats.totalIssued}
                  </p>
                  <p className="text-xs text-slate-500 mt-1 tabular-nums">
                    {dashboard.stats.totalPreferential} Pref • {dashboard.stats.totalCommon} Comum
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-bold uppercase text-slate-500">Aguardando</p>
                  <p className="text-3xl font-black text-blue-600 tabular-nums mt-1">
                    {dashboard.stats.waitingTotal}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">Soma das 4 estações</p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-bold uppercase text-slate-500">Em Atendimento</p>
                  <p className="text-3xl font-black text-amber-600 tabular-nums mt-1">
                    {dashboard.stats.callingTotal}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Ausentes: {dashboard.stats.absentTotal}
                  </p>
                </div>
                <div className="bg-white rounded-2xl border border-slate-200 p-5">
                  <p className="text-xs font-bold uppercase text-slate-500">Finalizadas</p>
                  <p className="text-3xl font-black text-emerald-600 tabular-nums mt-1">
                    {dashboard.stats.finishedTotal}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    {dashboard.tickets.some((t) => t.missing_docs)
                      ? `${dashboard.tickets.filter((t) => t.missing_docs).length} por falta de documento`
                      : 'Fluxo concluído'}
                  </p>
                </div>
              </div>

              {/* Tickets table */}
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-base font-extrabold text-slate-900">
                    Senhas do Dia ({filteredTickets.length})
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: 'all', label: 'Todas' },
                      { id: 'waiting', label: 'Aguardando' },
                      { id: 'calling', label: 'Em Atendimento' },
                      { id: 'absent', label: 'Ausentes' },
                      { id: 'finished', label: 'Finalizadas' },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setStatusFilter(f.id as TicketStatus | 'all')}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border ${
                          statusFilter === f.id
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                        <th className="py-2.5 pr-4">Senha</th>
                        <th className="py-2.5 pr-4">Tipo</th>
                        <th className="py-2.5 pr-4">Status</th>
                        <th className="py-2.5 pr-4">Estação</th>
                        <th className="py-2.5 pr-4">Marcadores</th>
                        <th className="py-2.5 pr-4">Aluno</th>
                        <th className="py-2.5 text-right">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTickets.slice(0, 80).map((t) => (
                        <tr key={t.id}>
                          <td className="py-2.5 pr-4 font-black tabular-nums">{t.code}</td>
                          <td className="py-2.5 pr-4">
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-bold ${
                                t.type === 'preferential'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-blue-100 text-blue-900'
                              }`}
                            >
                              {t.type === 'preferential' ? 'Preferencial' : 'Comum'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-4 text-xs font-semibold">
                            {t.status === 'waiting' && 'Aguardando'}
                            {t.status === 'calling' && 'Em atendimento'}
                            {t.status === 'absent' && 'Ausente'}
                            {t.status === 'finished' &&
                              (t.missing_docs ? 'Falta de documento' : 'Finalizada')}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-600">
                            {t.current_station
                              ? dashboard.stations.find((s) => s.id === t.current_station)
                                  ?.shortName || t.current_station
                              : '-'}
                          </td>
                          <td className="py-2.5 pr-4">
                            <div className="flex gap-1">
                              {t.is_pcd && (
                                <span className="px-2 py-0.5 rounded bg-violet-100 text-violet-800 text-[11px] font-bold">
                                  PCD
                                </span>
                              )}
                              {t.is_integrado && (
                                <span className="px-2 py-0.5 rounded bg-cyan-100 text-cyan-800 text-[11px] font-bold">
                                  Integrado
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-slate-600">
                            {t.student_name || '-'}
                          </td>
                          <td className="py-2.5 text-right">
                            {t.status === 'absent' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void api.requeueAbsent(t.id, true).then(() => loadDashboard(false))
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                Recolocar
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredTickets.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Nenhuma senha encontrada neste filtro.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'priority' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-6">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  Regra de Prioridade entre Preferencial e Comum
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  A alteração passa a valer imediatamente em todas as estações.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label
                  className={`rounded-2xl border-2 p-5 cursor-pointer transition-all ${
                    priorityMode === 'absolute'
                      ? 'border-blue-600 bg-blue-50/50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="priorityMode"
                    checked={priorityMode === 'absolute'}
                    onChange={() => setPriorityMode('absolute')}
                    className="sr-only"
                  />
                  <span className="block text-base font-extrabold text-slate-900">
                    Prioridade Absoluta
                  </span>
                  <span className="block text-sm text-slate-600 mt-1">
                    Chama todas as senhas Preferenciais aguardando na estação antes de chamar a
                    próxima Comum.
                  </span>
                </label>

                <label
                  className={`rounded-2xl border-2 p-5 cursor-pointer transition-all ${
                    priorityMode === 'interleaved'
                      ? 'border-blue-600 bg-blue-50/50'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <input
                    type="radio"
                    name="priorityMode"
                    checked={priorityMode === 'interleaved'}
                    onChange={() => setPriorityMode('interleaved')}
                    className="sr-only"
                  />
                  <span className="block text-base font-extrabold text-slate-900">
                    Fila Intercalada
                  </span>
                  <span className="block text-sm text-slate-600 mt-1">
                    Alterna automaticamente entre Preferenciais e Comuns conforme a proporção
                    definida abaixo.
                  </span>
                </label>
              </div>

              {priorityMode === 'interleaved' && (
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-5 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                        Preferenciais por ciclo
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={prefCount}
                        onChange={(e) => setPrefCount(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                        Comuns por ciclo
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={commonCount}
                        onChange={(e) => setCommonCount(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-bold"
                      />
                    </div>
                  </div>
                  <p className="text-sm text-slate-700">
                    Sequência quando houver ambos os tipos na fila:{' '}
                    <strong className="font-mono">{interleavedPreview} ...</strong>
                  </p>
                </div>
              )}

              <button
                type="button"
                onClick={() => void handleSavePriority()}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
              >
                <Save className="w-4 h-4" />
                Salvar Regra de Prioridade
              </button>
            </div>
          )}

          {tab === 'printer' && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-3xl space-y-6">
              <h2 className="text-lg font-extrabold text-slate-900">
                Identificação da Escola e Impressora Térmica
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Nome da Escola
                  </label>
                  <input
                    type="text"
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Título do Evento
                  </label>
                  <input
                    type="text"
                    value={eventTitle}
                    onChange={(e) => setEventTitle(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Modo de Impressão do Totem
                  </label>
                  <select
                    value={printMode}
                    onChange={(e) => setPrintMode(e.target.value as PrintMode)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white"
                  >
                    <option value="browser">Impressão pelo Navegador / Quiosque (USB/Windows)</option>
                    <option value="network_escpos">Impressora Térmica de Rede (ESC/POS TCP)</option>
                    <option value="none">Somente Tela (sem impressão física)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Largura da Bobina
                  </label>
                  <select
                    value={paperWidth}
                    onChange={(e) => setPaperWidth(e.target.value as PaperWidth)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white"
                  >
                    <option value="80mm">80mm (padrão)</option>
                    <option value="58mm">58mm (compacta)</option>
                  </select>
                </div>
              </div>

              {printMode === 'network_escpos' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl bg-slate-50 border border-slate-200 p-4">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                      IP da Impressora Térmica
                    </label>
                    <input
                      type="text"
                      value={printerHost}
                      onChange={(e) => setPrinterHost(e.target.value)}
                      placeholder="Ex.: 192.168.1.200"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                      Porta TCP
                    </label>
                    <input
                      type="number"
                      value={printerPort}
                      onChange={(e) => setPrinterPort(Number(e.target.value) || 9100)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Alterar PIN do Admin (deixe em branco para manter)
                </label>
                <input
                  type="password"
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value)}
                  placeholder="Novo PIN (mínimo 4 caracteres)"
                  className="w-full sm:w-72 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                  Alterar PIN da equipe (tela de atendimento)
                </label>
                <input
                  type="password"
                  value={newStaffPin}
                  onChange={(e) => setNewStaffPin(e.target.value)}
                  placeholder="Novo PIN da equipe (mínimo 4 caracteres)"
                  className="w-full sm:w-72 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => void handleSavePrinterAndSchool()}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  Salvar Configurações
                </button>
                <button
                  type="button"
                  onClick={() => void handlePrintTest()}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-900 font-bold cursor-pointer border border-slate-300"
                >
                  <Printer className="w-4 h-4" />
                  Imprimir Cupom de Teste
                </button>
              </div>
            </div>
          )}

          {tab === 'counters' && dashboard && (
            <div className="space-y-6">
              <form
                onSubmit={(e) => void handleAddCounter(e)}
                className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-end gap-4"
              >
                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Estação
                  </label>
                  <select
                    value={newCounterStation}
                    onChange={(e) => setNewCounterStation(e.target.value as StationId)}
                    className="rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold bg-white"
                  >
                    {dashboard.stations.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex-1 min-w-[200px]">
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Nome do Guichê / Sala
                  </label>
                  <input
                    type="text"
                    value={newCounterName}
                    onChange={(e) => setNewCounterName(e.target.value)}
                    placeholder="Ex.: Guichê 4"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-sm cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Adicionar Guichê
                </button>
              </form>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {dashboard.stations.map((st) => {
                  const list = dashboard.allCounters.filter((c) => c.station === st.id);
                  return (
                    <div
                      key={st.id}
                      className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: st.color }}
                        />
                        <h3 className="font-extrabold text-slate-900">{st.name}</h3>
                      </div>

                      <div className="space-y-2">
                        {list.map((counter) => (
                          <div
                            key={counter.id}
                            className="flex items-center gap-2 rounded-xl border border-slate-200 p-2.5 bg-slate-50"
                          >
                            <input
                              type="text"
                              value={editingCounterNames[counter.id] ?? counter.name}
                              onChange={(e) =>
                                setEditingCounterNames((prev) => ({
                                  ...prev,
                                  [counter.id]: e.target.value,
                                }))
                              }
                              className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateCounter(counter.id, {
                                  name: editingCounterNames[counter.id],
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void handleUpdateCounter(counter.id, { active: !counter.active })
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                                counter.active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {counter.active ? 'Ativo' : 'Inativo'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCounter(counter.id)}
                              title="Remover guichê"
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'system' && dashboard && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <h2 className="text-lg font-extrabold text-slate-900">
                  Endereços na Rede Local e Links Rápidos
                </h2>
                <p className="text-sm text-slate-600">
                  Abra estes endereços nos computadores das estações, na TV da sala de espera e no
                  totem da entrada:
                </p>

                <div className="space-y-2.5">
                  {[
                    window.location.origin,
                    ...dashboard.networkUrls.filter((u) => u !== window.location.origin),
                  ].map((baseUrl) => (
                    <div
                      key={baseUrl}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-3 flex items-center justify-between gap-3"
                    >
                      <code className="text-sm font-bold text-slate-800 break-all">{baseUrl}</code>
                      <button
                        type="button"
                        onClick={() => {
                          // A área de transferência não existe em http:// na rede local.
                          if (!navigator.clipboard) return;
                          void navigator.clipboard.writeText(baseUrl);
                          setCopiedUrl(baseUrl);
                          window.setTimeout(() => setCopiedUrl(null), 2000);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold cursor-pointer shrink-0"
                      >
                        {copiedUrl === baseUrl ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" /> Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copiar
                          </>
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                <div className="pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => void api.downloadCsv()}
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Baixar Relatório do Dia (CSV)
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-rose-200 p-6 space-y-4">
                <h2 className="text-lg font-extrabold text-rose-700">
                  Iniciar Novo Dia / Zerar Senhas
                </h2>
                <p className="text-sm text-slate-600">
                  Cria uma nova sessão diária, reiniciando a contagem para <strong>C-001</strong> e{' '}
                  <strong>P-001</strong> e limpando o painel da TV. Os registros dos dias anteriores
                  continuam salvos no banco de dados.
                </p>

                <div>
                  <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                    Digite ZERAR para confirmar
                  </label>
                  <input
                    type="text"
                    value={resetConfirm}
                    onChange={(e) => setResetConfirm(e.target.value)}
                    placeholder="ZERAR"
                    className="w-full sm:w-64 rounded-xl border border-rose-300 px-3 py-2 text-sm font-bold uppercase"
                  />
                </div>

                <button
                  type="button"
                  disabled={resetConfirm.trim().toUpperCase() !== 'ZERAR'}
                  onClick={() => void handleResetDay()}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white font-bold text-sm cursor-pointer disabled:cursor-not-allowed"
                >
                  <RotateCcw className="w-4 h-4" />
                  Zerar Senhas e Iniciar Novo Dia
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      <ThermalReceipt receipt={testReceipt} />
    </>
  );
}
