import { useEffect, useState } from 'react';
import { Accessibility, CheckCircle2, Printer, Ticket as TicketIcon, Users } from 'lucide-react';
import { api } from '../api';
import { ThermalReceipt } from '../components/ThermalReceipt';
import { useQueueStream } from '../hooks/useQueueStream';
import type { ReceiptData, Ticket, TicketType } from '../types';

export function TotemPage() {
  const { state } = useQueueStream();
  const [issuing, setIssuing] = useState(false);
  const [issuedTicket, setIssuedTicket] = useState<Ticket | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [printStatus, setPrintStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState<number>(0);

  const settings = state?.settings;
  const schoolName = settings?.school_name || 'Escola Técnica Estadual';
  const eventTitle = settings?.event_title || 'Período de Matrículas';

  useEffect(() => {
    if (!issuedTicket) return;
    setCountdown(5);
    const interval = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          clearInterval(interval);
          setIssuedTicket(null);
          setPrintStatus(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [issuedTicket]);

  const handleIssue = async (type: TicketType) => {
    if (issuing) return;
    setIssuing(true);
    setError(null);
    setPrintStatus(null);

    try {
      const { ticket, printResult } = await api.issueTicket(type);
      const nextReceipt: ReceiptData = {
        schoolName,
        eventTitle,
        code: ticket.code,
        type: ticket.type,
        createdAt: ticket.created_at,
        paperWidth: settings?.paper_width || '80mm',
      };
      setReceipt(nextReceipt);
      setIssuedTicket(ticket);

      if (printResult.mode === 'browser') {
        setPrintStatus('Enviando para impressora...');
        window.setTimeout(() => {
          window.print();
          setPrintStatus('Comprovante enviado para impressão.');
        }, 120);
      } else if (printResult.mode === 'network_escpos') {
        setPrintStatus(
          printResult.ok
            ? 'Comprovante impresso na impressora térmica.'
            : `Senha gerada, mas houve falha na impressora: ${printResult.error || 'verifique a rede'}`,
        );
      } else {
        setPrintStatus('Modo somente tela (sem impressão física).');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao gerar senha. Tente novamente.');
    } finally {
      setIssuing(false);
    }
  };

  const handleReprint = () => {
    if (!receipt) return;
    window.print();
  };

  const handleResetNow = () => {
    setIssuedTicket(null);
    setPrintStatus(null);
    setCountdown(0);
  };

  return (
    <>
      <div className="no-print min-h-screen bg-slate-900 text-white flex flex-col justify-between p-6 sm:p-10 select-none">
        <header className="text-center max-w-4xl mx-auto">
          <p className="text-sm sm:text-base font-bold uppercase tracking-[0.2em] text-sky-400">
            {eventTitle}
          </p>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight mt-1">{schoolName}</h1>
          <p className="text-slate-300 text-base sm:text-xl mt-3">
            Toque na opção correspondente para retirar sua senha de atendimento
          </p>
        </header>

        <main className="flex-1 flex items-center justify-center my-6">
          {issuedTicket ? (
            <div className="w-full max-w-2xl bg-white text-slate-900 rounded-3xl p-8 sm:p-12 shadow-2xl text-center">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-emerald-100 text-emerald-700 mb-4">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <p className="text-sm font-bold uppercase tracking-widest text-slate-500">
                Sua senha foi gerada
              </p>

              <div className="mt-4 mb-3">
                <span
                  className={`inline-block px-4 py-1.5 rounded-full text-sm font-extrabold uppercase tracking-wider ${
                    issuedTicket.type === 'preferential'
                      ? 'bg-amber-100 text-amber-900 border border-amber-300'
                      : 'bg-blue-100 text-blue-900 border border-blue-300'
                  }`}
                >
                  {issuedTicket.type === 'preferential'
                    ? 'Atendimento Preferencial'
                    : 'Atendimento Comum'}
                </span>
              </div>

              <p className="text-7xl sm:text-8xl font-black tracking-tight text-slate-900 tabular-nums my-4">
                {issuedTicket.code}
              </p>

              <p className="text-lg font-medium text-slate-700">
                Aguarde na sala de espera e acompanhe o chamado na TV.
              </p>

              {printStatus && (
                <p className="mt-3 text-sm font-semibold text-slate-600 bg-slate-100 rounded-xl py-2 px-4 inline-flex items-center gap-2">
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>{printStatus}</span>
                </p>
              )}

              <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
                {settings?.print_mode !== 'network_escpos' && (
                  <button
                    type="button"
                    onClick={handleReprint}
                    className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-900 font-bold text-base cursor-pointer transition-colors"
                  >
                    <Printer className="w-5 h-5" />
                    Imprimir novamente
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleResetNow}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-base cursor-pointer transition-colors"
                >
                  <TicketIcon className="w-5 h-5" />
                  Emitir outra senha ({countdown}s)
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-5xl grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
              <button
                type="button"
                disabled={issuing}
                onClick={() => void handleIssue('common')}
                className="group relative bg-blue-600 hover:bg-blue-500 active:scale-[0.99] disabled:opacity-60 rounded-3xl p-8 sm:p-12 text-left shadow-2xl border-4 border-blue-400/50 transition-all cursor-pointer flex flex-col justify-between min-h-[260px] sm:min-h-[320px]"
              >
                <div className="flex items-center justify-between">
                  <span className="p-4 rounded-2xl bg-white/15">
                    <Users className="w-12 h-12 text-white" />
                  </span>
                  <span className="text-xs font-bold uppercase tracking-widest bg-white/20 px-3 py-1.5 rounded-full">
                    Letra C
                  </span>
                </div>
                <div className="mt-8">
                  <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
                    SENHA COMUM
                  </h2>
                  <p className="text-blue-100 text-base sm:text-lg mt-2 leading-snug">
                    Atendimento regular para conferência de documentos, APM e matrícula.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={issuing}
                onClick={() => void handleIssue('preferential')}
                className="group relative bg-amber-500 hover:bg-amber-400 active:scale-[0.99] disabled:opacity-60 rounded-3xl p-8 sm:p-12 text-left shadow-2xl border-4 border-amber-300/60 text-slate-950 transition-all cursor-pointer flex flex-col justify-between min-h-[260px] sm:min-h-[320px]"
              >
                <div className="flex items-center justify-between">
                  <span className="p-4 rounded-2xl bg-slate-950/15">
                    <Accessibility className="w-12 h-12 text-slate-950" />
                  </span>
                  <span className="text-xs font-extrabold uppercase tracking-widest bg-slate-950/15 px-3 py-1.5 rounded-full">
                    Letra P • Prioridade
                  </span>
                </div>
                <div className="mt-8">
                  <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-950">
                    SENHA PREFERENCIAL
                  </h2>
                  <p className="text-slate-900 font-semibold text-base sm:text-lg mt-2 leading-snug">
                    Pessoas com Deficiência (PCD), Idosos (60+), Gestantes, Lactantes e Criança de Colo.
                  </p>
                </div>
              </button>
            </div>
          )}
        </main>

        <footer className="text-center space-y-2">
          {error && (
            <p className="text-sm font-bold text-rose-300 bg-rose-950/70 border border-rose-700 rounded-xl px-4 py-2 inline-block">
              {error}
            </p>
          )}
          <p className="text-xs sm:text-sm text-slate-400">
            Etapas: 1º APM e Conferência de Documentos • 2º Matrícula • 3º Ficha de Saúde (PCD) / Livros (Integrado)
          </p>
        </footer>
      </div>

      <ThermalReceipt receipt={receipt} />
    </>
  );
}
