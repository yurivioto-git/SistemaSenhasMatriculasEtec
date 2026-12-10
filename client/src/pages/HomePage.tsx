import { Link } from 'react-router-dom';
import { Monitor, Printer, Settings, Users, ArrowRight, Wifi, WifiOff } from 'lucide-react';
import { useQueueStream } from '../hooks/useQueueStream';

export function HomePage() {
  const { state, connected } = useQueueStream();

  const schoolName = state?.settings.school_name || 'Escola Técnica Estadual';
  const eventTitle = state?.settings.event_title || 'Período de Matrículas';
  const priorityLabel =
    state?.settings.priority_mode === 'interleaved'
      ? `Intercalada (${state.settings.interleave_pref_count} Pref : ${state.settings.interleave_common_count} Comum)`
      : 'Prioridade Absoluta (Preferenciais primeiro)';

  const cards = [
    {
      to: '/totem',
      title: 'Totem de Entrada',
      description: 'Terminal para o responsável retirar senha Comum ou Preferencial com impressão térmica.',
      icon: Printer,
      accent: 'bg-blue-600 text-white',
      border: 'hover:border-blue-400',
    },
    {
      to: '/tv',
      title: 'Painel da TV',
      description: 'Tela cheia para a sala de espera exibir chamadas em tempo real com sinal sonoro e voz.',
      icon: Monitor,
      accent: 'bg-slate-900 text-white',
      border: 'hover:border-slate-500',
    },
    {
      to: '/atendimento',
      title: 'Estações de Atendimento',
      description: 'Painel dos funcionários para chamar, conferir APM, matricular, Ficha de Saúde (PCD) e Livros.',
      icon: Users,
      accent: 'bg-emerald-600 text-white',
      border: 'hover:border-emerald-400',
    },
    {
      to: '/admin',
      title: 'Administração',
      description: 'Alternar regra de prioridade, configurar impressora, guichês, relatório CSV e novo dia.',
      icon: Settings,
      accent: 'bg-amber-600 text-white',
      border: 'hover:border-amber-400',
    },
  ];

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      <header className="bg-white border-b border-slate-200 px-6 py-5">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-blue-700">
              {eventTitle}
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">{schoolName}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-700 border border-slate-200">
              Regra ativa: {priorityLabel}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                connected
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border border-rose-200'
              }`}
            >
              {connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {connected ? 'Tempo real ativo' : 'Reconectando...'}
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 space-y-8">
        <section className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.to}
                to={card.to}
                className={`group bg-white rounded-2xl border border-slate-200 p-6 shadow-sm transition-all hover:shadow-md ${card.border} flex items-start gap-4`}
              >
                <div className={`p-3.5 rounded-xl shrink-0 ${card.accent}`}>
                  <Icon className="w-7 h-7" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-lg font-bold text-slate-900 group-hover:text-blue-700 transition-colors">
                      {card.title}
                    </h2>
                    <ArrowRight className="w-5 h-5 text-slate-400 group-hover:translate-x-1 group-hover:text-blue-600 transition-all shrink-0" />
                  </div>
                  <p className="text-sm text-slate-600 mt-1 leading-relaxed">{card.description}</p>
                </div>
              </Link>
            );
          })}
        </section>

        {state && (
          <section className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold uppercase tracking-wider text-slate-500">
                Movimento Atual nas Estações
              </h3>
              <span className="text-sm text-slate-600 tabular-nums">
                Total emitidas hoje: <strong>{state.stats.totalIssued}</strong> • Finalizadas:{' '}
                <strong>{state.stats.finishedTotal}</strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {state.stations.map((station) => {
                const counts = state.stats.waitingByStation[station.id];
                return (
                  <div
                    key={station.id}
                    className="rounded-xl border border-slate-200 p-4 bg-slate-50/70"
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: station.color }}
                      />
                      <span className="font-bold text-sm text-slate-900 truncate">
                        {station.shortName}
                      </span>
                    </div>
                    <p className="text-3xl font-black text-slate-900 tabular-nums">{counts.total}</p>
                    <p className="text-xs text-slate-600 mt-1 tabular-nums">
                      {counts.preferential} Preferencial • {counts.common} Comum
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
