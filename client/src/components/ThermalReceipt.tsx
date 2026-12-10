import type { ReceiptData } from '../types';

function formatReceiptDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function ThermalReceipt({ receipt }: { receipt: ReceiptData | null }) {
  if (!receipt) return null;

  const is58 = receipt.paperWidth === '58mm';
  const isPref = receipt.type === 'preferential';

  return (
    <div
      className={`print-only ${is58 ? 'paper-58mm' : 'paper-80mm'} text-black bg-white text-center font-sans`}
    >
      <div className="border-b-2 border-dashed border-black pb-2 mb-2">
        <p className={`${is58 ? 'text-xs' : 'text-sm'} font-bold uppercase leading-tight`}>
          {receipt.schoolName}
        </p>
        <p className="text-[11px] uppercase tracking-wide mt-0.5">{receipt.eventTitle}</p>
      </div>

      <div className="my-2">
        <span className="inline-block border-2 border-black px-2 py-0.5 text-xs font-extrabold uppercase tracking-wider">
          {isPref ? 'ATENDIMENTO PREFERENCIAL' : 'ATENDIMENTO COMUM'}
        </span>
      </div>

      <div className="my-3">
        <p
          className={`${is58 ? 'text-4xl' : 'text-5xl'} font-black tracking-tight tabular-nums leading-none`}
        >
          {receipt.code}
        </p>
      </div>

      <div className="border-t-2 border-dashed border-black pt-2 mt-2 text-[11px] leading-snug">
        <p className="font-semibold">Emitida em: {formatReceiptDate(receipt.createdAt)}</p>
        <p className="mt-1">
          Aguarde o chamado pelo painel da TV na sala de espera.
        </p>
        {isPref && (
          <p className="mt-1 text-[10px]">
            Prioridade: PCD, Idoso, Gestante, Lactante ou Criança de Colo.
          </p>
        )}
        <p className="mt-2 text-[10px] font-medium">
          1º APM / Docs • 2º Matrícula • 3º Saúde/Livros
        </p>
      </div>
    </div>
  );
}
