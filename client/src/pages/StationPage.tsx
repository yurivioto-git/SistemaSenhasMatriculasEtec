import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CheckCircle2,
  Clock,
  PhoneCall,
  RotateCcw,
  UserX,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { api, getStoredStaffToken, setStoredStaffToken, STAFF_LOGOUT_EVENT } from '../api';
import { useQueueStream } from '../hooks/useQueueStream';
import type { StationId, Ticket } from '../types';

const STORAGE_STATION_KEY = 'senhas_station_id';
const STORAGE_COUNTER_KEY = 'senhas_counter_id';

function formatWaitMinutes(iso: string): string {
  const diffMs = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'agora';
  return `${mins} min`;
}

export function StationPage() {
  const [authed, setAuthed] = useState(() => Boolean(getStoredStaffToken()));

  useEffect(() => {
    const handleLogout = () => setAuthed(false);
    window.addEventListener(STAFF_LOGOUT_EVENT, handleLogout);
    return () => window.removeEventListener(STAFF_LOGOUT_EVENT, handleLogout);
  }, []);

  return authed ? (
    <StationPanel onLogout={() => setAuthed(false)} />
  ) : (
    <StaffLogin onLogin={() => setAuthed(true)} />
  );
}

function StaffLogin({ onLogin }: { onLogin: () => void }) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.staffLogin(pin);
      setStoredStaffToken(token);
      onLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN incorreto.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center p-6">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8 space-y-4"
      >
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Estação de Atendimento</h1>
          <p className="text-xs text-slate-500">Informe o PIN da equipe de matrícula</p>
        </div>
        <input
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="PIN da equipe"
          aria-label="PIN da equipe"
          autoFocus
          className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base font-bold tracking-widest focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        {error && (
          <p className="text-sm font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={busy || !pin.trim()}
          className="w-full py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white font-bold cursor-pointer"
        >
          {busy ? 'Entrando...' : 'Entrar'}
        </button>
        <Link to="/" className="block text-center text-xs font-semibold text-slate-500 hover:text-slate-800">
          Voltar para a tela inicial
        </Link>
      </form>
    </div>
  );
}

function StationPanel({ onLogout }: { onLogout: () => void }) {
  const { state, connected } = useQueueStream({ fetchState: api.getStaffState });

  const [selectedStation, setSelectedStation] = useState<StationId>(() => {
    const saved = localStorage.getItem(STORAGE_STATION_KEY);
    if (saved === 'apm' || saved === 'matricula' || saved === 'pcd' || saved === 'livros') {
      return saved;
    }
    return 'apm';
  });

  const [selectedCounterId, setSelectedCounterId] = useState<number>(() => {
    const saved = Number.parseInt(localStorage.getItem(STORAGE_COUNTER_KEY) || '0', 10);
    return Number.isInteger(saved) && saved > 0 ? saved : 0;
  });

  const [rightTab, setRightTab] = useState<'queue' | 'absent'>('queue');
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmAbsent, setConfirmAbsent] = useState(false);
  const [confirmMissingDocs, setConfirmMissingDocs] = useState(false);

  // Form states for current ticket
  const [isIntegrado, setIsIntegrado] = useState(false);
  const [isPcd, setIsPcd] = useState(false);
  const [studentName, setStudentName] = useState('');
  const [notes, setNotes] = useState('');

  const stationCounters = useMemo(() => {
    return (state?.counters || []).filter((c) => c.station === selectedStation && c.active);
  }, [state?.counters, selectedStation]);

  // Keep counterId synchronized with available counters for the selected station
  useEffect(() => {
    if (stationCounters.length === 0) {
      setSelectedCounterId(0);
      return;
    }
    const stillValid = stationCounters.some((c) => c.id === selectedCounterId);
    if (!stillValid) {
      const firstId = stationCounters[0].id;
      setSelectedCounterId(firstId);
      localStorage.setItem(STORAGE_COUNTER_KEY, String(firstId));
    }
  }, [stationCounters, selectedCounterId]);

  const handleStationChange = (next: StationId) => {
    setSelectedStation(next);
    localStorage.setItem(STORAGE_STATION_KEY, next);
    setConfirmAbsent(false);
    setConfirmMissingDocs(false);
    setFeedback(null);
  };

  const handleCounterChange = (id: number) => {
    setSelectedCounterId(id);
    localStorage.setItem(STORAGE_COUNTER_KEY, String(id));
    setConfirmAbsent(false);
    setConfirmMissingDocs(false);
    setFeedback(null);
  };

  const activeTicket: Ticket | null = selectedCounterId
    ? state?.activeCalls[selectedCounterId] || null
    : null;

  // Sync form fields whenever active ticket changes
  useEffect(() => {
    setConfirmMissingDocs(false);
    if (activeTicket) {
      setIsIntegrado(activeTicket.is_integrado);
      setIsPcd(activeTicket.is_pcd);
      setStudentName(activeTicket.student_name || '');
      setNotes(activeTicket.notes || '');
      setConfirmAbsent(false);
    } else {
      setIsIntegrado(false);
      setIsPcd(false);
      setStudentName('');
      setNotes('');
      setConfirmAbsent(false);
    }
  }, [activeTicket?.id]);

  const waitingQueue = state?.queues[selectedStation] || [];
  const absentQueue = state?.absentByStation[selectedStation] || [];
  const stationMeta = state?.stations.find((s) => s.id === selectedStation);

  const nextDestinationLabel = useMemo(() => {
    if (selectedStation === 'apm') {
      return 'Volta para a espera → Matrícula';
    }
    if (selectedStation === 'matricula') {
      if (isPcd && !activeTicket?.pcd_done) {
        return isIntegrado && !activeTicket?.livros_done
          ? 'Estação PCD (Ficha de Saúde) → depois Entrega de Livros'
          : 'Estação PCD (Ficha de Saúde)';
      }
      if (isIntegrado && !activeTicket?.livros_done) {
        return 'Entrega de Livros (Curso Integrado)';
      }
      return 'Finalizar atendimento completo';
    }
    if (selectedStation === 'pcd') {
      if (isIntegrado && !activeTicket?.livros_done) {
        return 'Entrega de Livros (Curso Integrado)';
      }
      return 'Finalizar atendimento completo';
    }
    if (isPcd && !activeTicket?.pcd_done) {
      return 'Estação PCD (Ficha de Saúde)';
    }
    return 'Finalizar atendimento completo';
  }, [selectedStation, isIntegrado, isPcd, activeTicket?.pcd_done, activeTicket?.livros_done]);

  const handleCallNext = async () => {
    if (!selectedCounterId || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const res = await api.callNext(selectedStation, selectedCounterId);
      if (res.empty) {
        setFeedback({ type: 'err', text: 'Não há senhas aguardando nesta estação no momento.' });
      } else if (res.ticket) {
        setFeedback({ type: 'ok', text: `Senha ${res.ticket.code} chamada na TV.` });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao chamar senha.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRecall = async () => {
    if (!activeTicket || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await api.recallTicket(activeTicket.id);
      setFeedback({ type: 'ok', text: `Senha ${activeTicket.code} rechamada na TV.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao rechamar.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleComplete = async () => {
    if (!activeTicket || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const { ticket } = await api.completeTicket(activeTicket.id, {
        isIntegrado,
        isPcd,
        studentName,
        notes,
      });
      if (ticket.status === 'finished') {
        setFeedback({ type: 'ok', text: `Atendimento da senha ${ticket.code} finalizado.` });
      } else {
        const destName =
          state?.stations.find((s) => s.id === ticket.current_station)?.shortName ||
          ticket.current_station;
        setFeedback({
          type: 'ok',
          text: `Senha ${ticket.code} encaminhada para: ${destName}.`,
        });
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao concluir.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleMissingDocs = async () => {
    if (!activeTicket || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const { ticket } = await api.completeTicket(activeTicket.id, {
        missingDocs: true,
        studentName,
        notes,
      });
      setFeedback({
        type: 'ok',
        text: `Senha ${ticket.code} encerrada por falta de documento. Ao voltar, o aluno retira uma nova senha.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao encerrar.' });
    } finally {
      setBusyAction(false);
      setConfirmMissingDocs(false);
    }
  };

  const handleMarkAbsent = async () => {
    if (!activeTicket || busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      await api.markAbsent(activeTicket.id);
      setConfirmAbsent(false);
      setFeedback({
        type: 'ok',
        text: `Senha ${activeTicket.code} marcada como ausente.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao marcar ausente.' });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRequeue = async (ticketId: number) => {
    if (busyAction) return;
    setBusyAction(true);
    setFeedback(null);
    try {
      const { ticket } = await api.requeueAbsent(ticketId);
      setFeedback({ type: 'ok', text: `Senha ${ticket.code} voltou para a fila.` });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erro ao recolocar senha.' });
    } finally {
      setBusyAction(false);
    }
  };

  const priorityLabel =
    state?.settings.priority_mode === 'interleaved'
      ? `Intercalada ${state.settings.interleave_pref_count}:${state.settings.interleave_common_count}`
      : 'Prioridade Absoluta';

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* Top bar */}
      <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-4">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600"
              title="Voltar ao início"
            >
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <div>
              <h1 className="text-xl font-extrabold text-slate-900">Estação de Atendimento</h1>
              <p className="text-xs text-slate-500">
                {state?.settings.school_name || 'Sistema de Matrículas'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label className="text-xs font-bold uppercase text-slate-500">Estação</label>
              <select
                value={selectedStation}
                onChange={(e) => handleStationChange(e.target.value as StationId)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {(state?.stations || []).map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-bold uppercase text-slate-500">Guichê/Sala</label>
              <select
                value={selectedCounterId}
                onChange={(e) => handleCounterChange(Number(e.target.value))}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {stationCounters.length === 0 ? (
                  <option value={0}>Nenhum guichê ativo</option>
                ) : (
                  stationCounters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>

            <span className="px-3 py-1.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
              {priorityLabel}
            </span>

            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold border ${
                connected
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? 'Conectado' : 'Reconectando'}
            </span>

            <button
              type="button"
              onClick={() => void api.staffLogout().catch(() => {}).finally(onLogout)}
              className="px-3 py-1.5 rounded-full text-xs font-bold border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer"
            >
              Sair
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Current Call Control */}
        <section className="lg:col-span-7 space-y-4">
          {feedback && (
            <div
              className={`rounded-xl px-4 py-3 text-sm font-semibold border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div
              className="h-2 w-full"
              style={{ backgroundColor: stationMeta?.color || '#2563EB' }}
            />

            {!activeTicket ? (
              <div className="p-8 sm:p-10 text-center space-y-6">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                    {stationMeta?.name || selectedStation}
                  </p>
                  <h2 className="text-2xl font-extrabold text-slate-900 mt-1">
                    Guichê livre para próximo atendimento
                  </h2>
                  <p className="text-sm text-slate-500 mt-1">
                    {waitingQueue.length > 0
                      ? `Próxima senha na ordem de chamada: ${waitingQueue[0].code} (${
                          waitingQueue[0].type === 'preferential' ? 'Preferencial' : 'Comum'
                        })`
                      : 'Nenhuma senha aguardando nesta estação no momento.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={busyAction || waitingQueue.length === 0 || !selectedCounterId}
                  onClick={() => void handleCallNext()}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-8 py-4 rounded-2xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:text-slate-500 text-white font-extrabold text-lg shadow-sm cursor-pointer disabled:cursor-not-allowed transition-colors"
                >
                  <PhoneCall className="w-6 h-6" />
                  Chamar Próxima Senha
                </button>
              </div>
            ) : (
              <div className="p-6 sm:p-8 space-y-6">
                {/* Active Ticket Header */}
                <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-extrabold uppercase ${
                          activeTicket.type === 'preferential'
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-blue-100 text-blue-900 border border-blue-300'
                        }`}
                      >
                        {activeTicket.type === 'preferential' ? 'Preferencial' : 'Comum'}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                        <Clock className="w-3.5 h-3.5" />
                        Chamada há {formatWaitMinutes(activeTicket.called_at || activeTicket.created_at)}
                      </span>
                    </div>
                    <p className="text-5xl font-black text-slate-900 tabular-nums mt-2">
                      {activeTicket.code}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRecall()}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm cursor-pointer transition-colors"
                    >
                      <BellRing className="w-4 h-4" />
                      Rechamar na TV
                    </button>

                    {!confirmAbsent ? (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => setConfirmAbsent(true)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-sm cursor-pointer transition-colors"
                      >
                        <UserX className="w-4 h-4" />
                        Não Compareceu
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-300 rounded-xl p-1">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleMarkAbsent()}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirmar Ausente
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmAbsent(false)}
                          className="px-2.5 py-1.5 rounded-lg text-slate-600 hover:bg-white text-xs font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Contextual Routing & Optional Fields */}
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                        Nome do aluno (opcional)
                      </label>
                      <input
                        type="text"
                        value={studentName}
                        onChange={(e) => setStudentName(e.target.value)}
                        placeholder="Ex.: Maria Silva"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold uppercase text-slate-500 mb-1">
                        Observação (opcional)
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Ex.: Faltou cópia do RG"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Checkboxes */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      {selectedStation === 'apm'
                        ? 'Pré-identificação opcional (será confirmada na Matrícula)'
                        : 'Encaminhamento após esta estação'}
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {!activeTicket.pcd_done && selectedStation !== 'pcd' && (
                        <label className="flex items-start gap-3 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer hover:border-violet-400 transition-colors">
                          <input
                            type="checkbox"
                            checked={isPcd}
                            onChange={(e) => setIsPcd(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-violet-600"
                          />
                          <div>
                            <span className="block text-sm font-bold text-slate-900">
                              Caso PCD (Ficha de Saúde)
                            </span>
                            <span className="block text-xs text-slate-500">
                              Encaminha ao ambiente exclusivo após a matrícula
                            </span>
                          </div>
                        </label>
                      )}

                      {!activeTicket.livros_done && selectedStation !== 'livros' && (
                        <label className="flex items-start gap-3 p-3 rounded-xl bg-white border border-slate-200 cursor-pointer hover:border-cyan-400 transition-colors">
                          <input
                            type="checkbox"
                            checked={isIntegrado}
                            onChange={(e) => setIsIntegrado(e.target.checked)}
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cyan-600"
                          />
                          <div>
                            <span className="block text-sm font-bold text-slate-900">
                              Curso Integrado
                            </span>
                            <span className="block text-xs text-slate-500">
                              Encaminha para Entrega de Livros
                            </span>
                          </div>
                        </label>
                      )}
                    </div>

                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5">
                      <ArrowRight className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>Próximo passo: {nextDestinationLabel}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleComplete()}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white font-extrabold text-base shadow-sm cursor-pointer transition-colors"
                >
                  <CheckCircle2 className="w-5 h-5" />
                  {selectedStation === 'apm'
                    ? 'Concluir APM e Enviar para Matrícula'
                    : selectedStation === 'matricula'
                      ? 'Concluir Matrícula'
                      : selectedStation === 'pcd'
                        ? 'Concluir Ficha de Saúde'
                        : 'Finalizar Entrega de Livros'}
                </button>

                {selectedStation === 'apm' &&
                  (!confirmMissingDocs ? (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => setConfirmMissingDocs(true)}
                      className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 font-bold text-sm cursor-pointer transition-colors"
                    >
                      <UserX className="w-4 h-4" />
                      Finalizar por Falta de Documento
                    </button>
                  ) : (
                    <div className="rounded-2xl bg-amber-50 border border-amber-300 p-4 space-y-3">
                      <p className="text-sm font-semibold text-amber-900">
                        Encerrar a senha {activeTicket.code}? O aluno terá que retirar uma nova senha
                        quando voltar. Anote na Observação o documento que faltou.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleMissingDocs()}
                          className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold cursor-pointer"
                        >
                          Confirmar Falta de Documento
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmMissingDocs(false)}
                          className="px-4 py-2.5 rounded-xl bg-white hover:bg-amber-100 text-slate-700 border border-slate-200 text-sm font-bold cursor-pointer"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: Waiting Queue & Absent */}
        <aside className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-col overflow-hidden">
          <div className="grid grid-cols-2 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setRightTab('queue')}
              className={`py-3.5 px-4 text-sm font-bold cursor-pointer transition-colors ${
                rightTab === 'queue'
                  ? 'bg-blue-50 text-blue-700 border-b-2 border-blue-600'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Fila de Espera ({waitingQueue.length})
            </button>
            <button
              type="button"
              onClick={() => setRightTab('absent')}
              className={`py-3.5 px-4 text-sm font-bold cursor-pointer transition-colors ${
                rightTab === 'absent'
                  ? 'bg-rose-50 text-rose-700 border-b-2 border-rose-600'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Ausentes ({absentQueue.length})
            </button>
          </div>

          <div className="p-4 flex-1 overflow-y-auto max-h-[540px]">
            {rightTab === 'queue' ? (
              waitingQueue.length === 0 ? (
                <p className="text-center text-sm text-slate-500 py-10">
                  Nenhuma senha aguardando nesta estação.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {waitingQueue.map((ticket, index) => (
                    <div
                      key={ticket.id}
                      className={`rounded-xl border px-4 py-3 flex items-center justify-between gap-3 ${
                        index === 0
                          ? 'bg-blue-50/70 border-blue-300'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xs font-extrabold text-slate-400 w-5 tabular-nums">
                          {index + 1}º
                        </span>
                        <span className="text-lg font-black text-slate-900 tabular-nums">
                          {ticket.code}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                            ticket.type === 'preferential'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-blue-100 text-blue-900'
                          }`}
                        >
                          {ticket.type === 'preferential' ? 'Pref' : 'Comum'}
                        </span>
                        {ticket.is_pcd && (
                          <span className="px-2 py-0.5 rounded-md bg-violet-100 text-violet-800 text-[11px] font-bold">
                            PCD
                          </span>
                        )}
                        {ticket.is_integrado && (
                          <span className="px-2 py-0.5 rounded-md bg-cyan-100 text-cyan-800 text-[11px] font-bold">
                            Integrado
                          </span>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        {index === 0 && (
                          <span className="block text-[10px] font-extrabold uppercase text-blue-700">
                            Próxima
                          </span>
                        )}
                        <span className="text-xs text-slate-500 tabular-nums">
                          {formatWaitMinutes(ticket.queue_entered_at)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : absentQueue.length === 0 ? (
              <p className="text-center text-sm text-slate-500 py-10">
                Nenhuma senha marcada como ausente nesta estação.
              </p>
            ) : (
              <div className="space-y-2.5">
                {absentQueue.map((ticket) => (
                  <div
                    key={ticket.id}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-lg font-black text-slate-900 tabular-nums">
                          {ticket.code}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase ${
                            ticket.type === 'preferential'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-blue-100 text-blue-900'
                          }`}
                        >
                          {ticket.type === 'preferential' ? 'Pref' : 'Comum'}
                        </span>
                      </div>
                      {ticket.student_name && (
                        <p className="text-xs text-slate-600 mt-0.5">{ticket.student_name}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void handleRequeue(ticket.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Recolocar na fila
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </aside>
      </main>
    </div>
  );
}
