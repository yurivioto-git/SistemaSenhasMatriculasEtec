import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Minimize2, Volume2, VolumeX, Mic, MicOff, Wifi, WifiOff } from 'lucide-react';
import { useQueueStream } from '../hooks/useQueueStream';
import type { CallEvent, StationId, StationMeta } from '../types';
import { playCallChime, speakCallAnnouncement, unlockAudio } from '../utils/audio';

function formatClock(date: Date): string {
  return date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function formatCallHour(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function TvPage() {
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [flashKey, setFlashKey] = useState(0);
  const [clock, setClock] = useState(() => new Date());

  const soundRef = useRef(soundEnabled);
  const voiceRef = useRef(voiceEnabled);
  soundRef.current = soundEnabled;
  voiceRef.current = voiceEnabled;

  const stationsMapRef = useRef<Record<string, StationMeta>>({});

  const handleCallEvent = useCallback(async (ev: CallEvent) => {
    setFlashKey((k) => k + 1);
    if (soundRef.current) {
      const played = await playCallChime();
      if (!played) {
        setAudioBlocked(true);
      } else {
        setAudioBlocked(false);
      }
    }
    if (voiceRef.current) {
      const meta = stationsMapRef.current[ev.station];
      window.setTimeout(() => {
        speakCallAnnouncement(ev, meta);
      }, 450);
    }
  }, []);

  const { state, connected } = useQueueStream({ onCallEvent: handleCallEvent });

  const stationsMap = useMemo(() => {
    const map: Record<string, StationMeta> = {};
    for (const s of state?.stations || []) {
      map[s.id] = s;
    }
    return map;
  }, [state?.stations]);

  stationsMapRef.current = stationsMap;

  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const handleFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFs);
    return () => document.removeEventListener('fullscreenchange', handleFs);
  }, []);

  const handleUnlockAudio = async () => {
    const ok = await unlockAudio();
    if (ok) {
      setAudioBlocked(false);
      await playCallChime();
    }
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore fullscreen errors
    }
  };

  const latest = state?.latestCall || null;
  const latestStation = latest ? stationsMap[latest.station] : null;
  const previousCalls = (state?.recentCalls || []).slice(1, 7);

  return (
    <div
      onClick={() => {
        if (audioBlocked) void handleUnlockAudio();
      }}
      className="min-h-screen bg-[#0B1120] text-white flex flex-col p-5 sm:p-8 select-none"
    >
      {/* Top Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-800">
        <div>
          <p className="text-xs sm:text-sm font-bold uppercase tracking-[0.2em] text-sky-400">
            {state?.settings.event_title || 'Período de Matrículas'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {state?.settings.school_name || 'Sala de Espera — Chamada de Senhas'}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          <div className="text-right mr-2">
            <p className="text-2xl sm:text-3xl font-black tabular-nums leading-none">
              {formatClock(clock)}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {clock.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })}
            </p>
          </div>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void unlockAudio();
              setSoundEnabled((v) => !v);
            }}
            title={soundEnabled ? 'Desativar campainha' : 'Ativar campainha'}
            className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
              soundEnabled
                ? 'bg-slate-800 border-slate-700 text-sky-400 hover:bg-slate-700'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:bg-slate-800'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setVoiceEnabled((v) => !v);
            }}
            title={voiceEnabled ? 'Desativar voz' : 'Ativar voz'}
            className={`p-2.5 rounded-xl border cursor-pointer transition-colors ${
              voiceEnabled
                ? 'bg-slate-800 border-slate-700 text-emerald-400 hover:bg-slate-700'
                : 'bg-slate-900 border-slate-800 text-slate-500 hover:bg-slate-800'
            }`}
          >
            {voiceEnabled ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
          </button>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFullscreen();
            }}
            title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
            className="p-2.5 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 hover:bg-slate-700 cursor-pointer transition-colors"
          >
            {isFullscreen ? <Minimize2 className="w-5 h-5" /> : <Maximize2 className="w-5 h-5" />}
          </button>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border ${
              connected
                ? 'bg-emerald-950/60 border-emerald-800 text-emerald-400'
                : 'bg-rose-950/60 border-rose-800 text-rose-400'
            }`}
          >
            {connected ? <Wifi className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
            {connected ? 'AO VIVO' : 'OFFLINE'}
          </span>
        </div>
      </header>

      {audioBlocked && (
        <div className="mt-4 bg-amber-500/20 border border-amber-400/50 text-amber-200 rounded-xl px-4 py-2.5 text-sm font-semibold text-center cursor-pointer">
          Clique em qualquer ponto da tela para liberar o áudio das chamadas na TV.
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-6 mt-6">
        {/* Current Call (Left 8 cols) */}
        <section className="lg:col-span-8 flex flex-col">
          <div
            key={flashKey}
            className="tv-call-flash flex-1 rounded-3xl bg-slate-900/90 border border-slate-700/80 overflow-hidden flex flex-col justify-between shadow-2xl"
          >
            <div
              className="h-3 w-full"
              style={{ backgroundColor: latestStation?.color || '#38BDF8' }}
            />

            {latest ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 sm:p-12 text-center">
                <div className="flex flex-wrap items-center justify-center gap-3 mb-4">
                  <span
                    className={`px-5 py-2 rounded-full text-base sm:text-lg font-black uppercase tracking-widest ${
                      latest.ticket_type === 'preferential'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-sky-500/20 text-sky-300 border border-sky-400/40'
                    }`}
                  >
                    {latest.ticket_type === 'preferential' ? 'PREFERENCIAL' : 'COMUM'}
                  </span>
                  {latest.is_recall && (
                    <span className="px-4 py-2 rounded-full text-sm font-extrabold uppercase tracking-wider bg-rose-500/25 text-rose-200 border border-rose-400/40">
                      Rechamada
                    </span>
                  )}
                </div>

                <p className="text-slate-400 text-lg sm:text-xl uppercase tracking-[0.25em] font-bold">
                  Senha Chamada
                </p>

                <p className="text-[5.5rem] sm:text-[8.5rem] lg:text-[10rem] font-black tracking-tight tabular-nums leading-none my-4 text-white">
                  {latest.ticket_code}
                </p>

                <div
                  className="mt-4 w-full max-w-2xl rounded-2xl px-6 py-5 border border-white/15"
                  style={{
                    backgroundColor: `${latestStation?.color || '#2563EB'}22`,
                  }}
                >
                  <p className="text-2xl sm:text-4xl font-extrabold text-white">
                    {latestStation?.name || latest.station}
                  </p>
                  <p className="text-3xl sm:text-5xl font-black text-sky-300 mt-2">
                    {latest.counter_name}
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-slate-400">
                <p className="text-2xl sm:text-3xl font-bold text-slate-300">
                  Aguardando primeira chamada...
                </p>
                <p className="text-base sm:text-lg mt-2">
                  Retire sua senha no totem da entrada e aguarde o aviso neste painel.
                </p>
              </div>
            )}

            {/* Queue summary bar */}
            {state && (
              <div className="bg-slate-950/70 border-t border-slate-800 px-6 py-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {state.stations.map((st) => {
                  const counts = state.stats.waitingByStation[st.id as StationId];
                  return (
                    <div key={st.id} className="flex items-center justify-between gap-2 bg-slate-900/80 rounded-xl px-3.5 py-2.5 border border-slate-800">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: st.color }}
                        />
                        <span className="text-xs sm:text-sm font-bold text-slate-200 truncate">
                          {st.shortName}
                        </span>
                      </div>
                      <span className="text-lg font-black tabular-nums text-white">
                        {counts.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Recent Calls (Right 4 cols) */}
        <aside className="lg:col-span-4 rounded-3xl bg-slate-900/80 border border-slate-800 p-6 flex flex-col">
          <h2 className="text-base sm:text-lg font-extrabold uppercase tracking-wider text-slate-300 mb-4">
            Últimas Chamadas
          </h2>

          {previousCalls.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-center text-slate-500 text-sm">
              Nenhuma chamada anterior registrada ainda.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {previousCalls.map((call) => {
                const st = stationsMap[call.station];
                return (
                  <div
                    key={call.id}
                    className="rounded-2xl bg-slate-950/70 border border-slate-800 px-4 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className="w-2 h-10 rounded-full shrink-0"
                        style={{ backgroundColor: st?.color || '#64748B' }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl font-black tabular-nums text-white">
                            {call.ticket_code}
                          </span>
                          {call.ticket_type === 'preferential' && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[10px] font-black uppercase">
                              Pref
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-slate-300 truncate">
                          {st?.shortName || call.station} • {call.counter_name}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 tabular-nums shrink-0">
                      {formatCallHour(call.called_at)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </main>
    </div>
  );
}
