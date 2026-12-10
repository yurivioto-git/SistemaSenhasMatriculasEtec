import net from 'node:net';
import type { PaperWidth, TicketType } from './types.js';

export interface EscPosTicketPayload {
  schoolName: string;
  eventTitle: string;
  code: string;
  type: TicketType;
  createdAt: string;
  paperWidth: PaperWidth;
}

function toAsciiClean(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${min}:${ss}`;
}

export function buildEscPosReceiptBuffer(payload: EscPosTicketPayload): Buffer {
  const cols = payload.paperWidth === '58mm' ? 32 : 42;
  const divider = '-'.repeat(cols);
  const typeLabel = payload.type === 'preferential' ? 'PREFERENCIAL' : 'COMUM';

  const chunks: Buffer[] = [];
  const push = (...bytes: number[]) => chunks.push(Buffer.from(bytes));
  const text = (line: string) => chunks.push(Buffer.from(`${toAsciiClean(line)}\n`, 'ascii'));

  // ESC @ - Initialize printer
  push(0x1b, 0x40);
  // ESC a 1 - Center alignment
  push(0x1b, 0x61, 0x01);

  // Header
  push(0x1b, 0x45, 0x01); // Bold ON
  text(payload.schoolName || 'Escola');
  push(0x1b, 0x45, 0x00); // Bold OFF
  text(payload.eventTitle || 'Periodo de Matriculas');
  text(divider);

  // Ticket Type
  push(0x1b, 0x45, 0x01);
  push(0x1d, 0x21, 0x01); // Double height
  text(`ATENDIMENTO ${typeLabel}`);
  push(0x1d, 0x21, 0x00);
  push(0x1b, 0x45, 0x00);
  text('');

  // Huge ticket code
  push(0x1b, 0x45, 0x01);
  push(0x1d, 0x21, 0x33); // 4x width & height
  text(payload.code);
  push(0x1d, 0x21, 0x00);
  push(0x1b, 0x45, 0x00);
  text('');

  text(divider);
  text(`Emitida em: ${formatDateTime(payload.createdAt)}`);
  text('Aguarde o chamado na TV da sala');
  text('de espera.');
  if (payload.type === 'preferential') {
    text('(PCD, Idoso, Gestante, Lactante, Colo)');
  }
  text('');
  text('');
  text('');

  // GS V 66 0 - Partial cut
  push(0x1d, 0x56, 0x42, 0x00);

  return Buffer.concat(chunks);
}

export async function printEscPosNetwork(
  host: string,
  port: number,
  payload: EscPosTicketPayload,
): Promise<{ ok: boolean; error?: string }> {
  const cleanHost = host.trim();
  if (!cleanHost) {
    return { ok: false, error: 'IP da impressora de rede não configurado.' };
  }

  const targetPort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 9100;
  const buffer = buildEscPosReceiptBuffer(payload);

  return new Promise((resolve) => {
    let settled = false;
    const socket = net.createConnection({ host: cleanHost, port: targetPort });

    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(3000);

    socket.on('connect', () => {
      socket.write(buffer, (err) => {
        if (err) {
          finish({ ok: false, error: `Falha ao enviar para impressora: ${err.message}` });
        } else {
          socket.end();
          finish({ ok: true });
        }
      });
    });

    socket.on('timeout', () => {
      finish({ ok: false, error: `Tempo esgotado ao conectar em ${cleanHost}:${targetPort}` });
    });

    socket.on('error', (err) => {
      finish({ ok: false, error: `Erro de conexão com impressora: ${err.message}` });
    });
  });
}
