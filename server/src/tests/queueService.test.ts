import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createDatabase } from '../db.js';
import { AppError, QueueService } from '../queueService.js';

function setupService() {
  const db = createDatabase(':memory:');
  const service = new QueueService(db);
  return { db, service };
}

function getCounterId(service: QueueService, station: 'apm' | 'matricula' | 'pcd' | 'livros', idx = 0) {
  const counters = service.listCounters().filter((c) => c.station === station);
  assert.ok(counters[idx], `Counter ${idx} missing for ${station}`);
  return counters[idx].id;
}

describe('QueueService — Fluxo, Prioridade e Concorrência', () => {
  it('emite senhas sequenciais C-001, C-002 e P-001 na estação APM', () => {
    const { db, service } = setupService();
    try {
      const c1 = service.issueTicket('common');
      const c2 = service.issueTicket('common');
      const p1 = service.issueTicket('preferential');

      assert.equal(c1.code, 'C-001');
      assert.equal(c2.code, 'C-002');
      assert.equal(p1.code, 'P-001');
      assert.equal(c1.current_station, 'apm');
      assert.equal(p1.current_station, 'apm');
      assert.equal(c1.status, 'waiting');
    } finally {
      db.close();
    }
  });

  it('aplica prioridade absoluta chamando todas as preferenciais antes das comuns', () => {
    const { db, service } = setupService();
    try {
      service.issueTicket('common'); // C-001
      service.issueTicket('common'); // C-002
      service.issueTicket('preferential'); // P-001
      service.issueTicket('preferential'); // P-002

      const apmCounter = getCounterId(service, 'apm', 0);
      const calledOrder: string[] = [];

      for (let i = 0; i < 4; i++) {
        const res = service.callNext('apm', apmCounter);
        assert.ok(res);
        calledOrder.push(res.ticket.code);
        service.completeTicket(res.ticket.id);
      }

      assert.deepEqual(calledOrder, ['P-001', 'P-002', 'C-001', 'C-002']);
    } finally {
      db.close();
    }
  });

  it('aplica fila intercalada 2:1 e não bloqueia quando um dos tipos acaba', () => {
    const { db, service } = setupService();
    try {
      service.updateSettings({
        priority_mode: 'interleaved',
        interleave_pref_count: 2,
        interleave_common_count: 1,
      });

      service.issueTicket('common'); // C-001
      service.issueTicket('common'); // C-002
      service.issueTicket('common'); // C-003
      service.issueTicket('preferential'); // P-001
      service.issueTicket('preferential'); // P-002
      service.issueTicket('preferential'); // P-003

      const apmCounter = getCounterId(service, 'apm', 0);
      const order: string[] = [];

      for (let i = 0; i < 6; i++) {
        const res = service.callNext('apm', apmCounter);
        assert.ok(res);
        order.push(res.ticket.code);
        service.completeTicket(res.ticket.id);
      }

      // Ciclo 2P : 1C -> P-001, P-002, C-001, depois P-003, depois só restam comuns C-002, C-003
      assert.deepEqual(order, ['P-001', 'P-002', 'C-001', 'P-003', 'C-002', 'C-003']);
    } finally {
      db.close();
    }
  });

  it('impede o mesmo guichê de chamar duas senhas simultâneas e distribui entre guichês diferentes', () => {
    const { db, service } = setupService();
    try {
      service.issueTicket('common');
      service.issueTicket('common');

      const mesa1 = getCounterId(service, 'apm', 0);
      const mesa2 = getCounterId(service, 'apm', 1);

      const first = service.callNext('apm', mesa1);
      assert.ok(first);
      assert.equal(first.ticket.code, 'C-001');

      assert.throws(
        () => service.callNext('apm', mesa1),
        (err: unknown) => err instanceof AppError && err.statusCode === 409,
      );

      const second = service.callNext('apm', mesa2);
      assert.ok(second);
      assert.equal(second.ticket.code, 'C-002');
    } finally {
      db.close();
    }
  });

  it('executa todos os fluxos de roteamento sem ciclos: normal, integrado, PCD e PCD+integrado', () => {
    const { db, service } = setupService();
    try {
      const apm = getCounterId(service, 'apm', 0);
      const mat = getCounterId(service, 'matricula', 0);
      const pcd = getCounterId(service, 'pcd', 0);
      const livros = getCounterId(service, 'livros', 0);

      // 1) Normal (não integrado, não PCD): APM -> Matrícula -> Finalizado
      service.issueTicket('common'); // C-001
      let call = service.callNext('apm', apm)!;
      let t = service.completeTicket(call.ticket.id);
      assert.equal(t.current_station, 'matricula');

      call = service.callNext('matricula', mat)!;
      t = service.completeTicket(call.ticket.id, { isIntegrado: false, isPcd: false });
      assert.equal(t.status, 'finished');
      assert.equal(t.current_station, null);

      // 2) Curso Integrado: APM -> Matrícula -> Livros -> Finalizado
      service.issueTicket('common'); // C-002
      call = service.callNext('apm', apm)!;
      service.completeTicket(call.ticket.id, { isIntegrado: true });
      call = service.callNext('matricula', mat)!;
      t = service.completeTicket(call.ticket.id, { isIntegrado: true, isPcd: false });
      assert.equal(t.current_station, 'livros');

      call = service.callNext('livros', livros)!;
      t = service.completeTicket(call.ticket.id);
      assert.equal(t.status, 'finished');

      // 3) PCD + Curso Integrado: APM -> Matrícula -> PCD (Ficha de Saúde) -> Livros -> Finalizado
      service.issueTicket('preferential'); // P-001
      call = service.callNext('apm', apm)!;
      service.completeTicket(call.ticket.id, { isPcd: true, isIntegrado: true });

      call = service.callNext('matricula', mat)!;
      t = service.completeTicket(call.ticket.id, { isPcd: true, isIntegrado: true });
      assert.equal(t.current_station, 'pcd');

      call = service.callNext('pcd', pcd)!;
      t = service.completeTicket(call.ticket.id);
      assert.equal(t.pcd_done, true);
      assert.equal(t.current_station, 'livros');

      call = service.callNext('livros', livros)!;
      t = service.completeTicket(call.ticket.id);
      assert.equal(t.livros_done, true);
      assert.equal(t.status, 'finished');
    } finally {
      db.close();
    }
  });

  it('encerra na APM por falta de documento, e só na APM', () => {
    const { db, service } = setupService();
    try {
      const apm = getCounterId(service, 'apm', 0);
      const mat = getCounterId(service, 'matricula', 0);

      service.issueTicket('common'); // C-001
      let call = service.callNext('apm', apm)!;
      const closed = service.completeTicket(call.ticket.id, { missingDocs: true, notes: 'Faltou RG' });
      assert.equal(closed.status, 'finished');
      assert.equal(closed.current_station, null);
      assert.equal(closed.notes, 'Faltou RG');
      assert.equal(service.getStaffState().queues.matricula.length, 0);
      assert.equal(service.getAdminDashboard().tickets[0].missing_docs, true);
      assert.ok(service.exportDayCsv().includes('C-001;Comum;Falta de documento'));

      // Ao voltar, o aluno retira uma senha nova e recomeça na APM.
      const again = service.issueTicket('common');
      assert.equal(again.code, 'C-002');
      assert.equal(again.current_station, 'apm');

      call = service.callNext('apm', apm)!;
      service.completeTicket(call.ticket.id);
      call = service.callNext('matricula', mat)!;
      assert.throws(
        () => service.completeTicket(call.ticket.id, { missingDocs: true }),
        (err: unknown) => err instanceof AppError && err.statusCode === 409,
      );
      assert.equal(service.getAdminDashboard().tickets[0].missing_docs, false);
    } finally {
      db.close();
    }
  });

  it('suporta ausente, recolocar na fila, rechamada, CSV e novo dia', () => {
    const { db, service } = setupService();
    try {
      const apm = getCounterId(service, 'apm', 0);
      const t = service.issueTicket('common'); // C-001

      const firstCall = service.callNext('apm', apm)!;
      const recalled = service.recallTicket(firstCall.ticket.id);
      assert.equal(recalled.callEvent.is_recall, true);

      const absent = service.markAbsent(t.id);
      assert.equal(absent.status, 'absent');

      const requeued = service.requeueAbsent(t.id);
      assert.equal(requeued.status, 'waiting');
      assert.equal(requeued.current_station, 'apm');

      const csv = service.exportDayCsv();
      assert.ok(csv.includes('C-001'));
      assert.ok(csv.includes('Comum'));

      const nextSettings = service.resetDaySession();
      assert.equal(nextSettings.active_day_session_id, 2);

      const newDayTicket = service.issueTicket('common');
      assert.equal(newDayTicket.code, 'C-001');
      assert.equal(newDayTicket.day_session_id, 2);
    } finally {
      db.close();
    }
  });
});
