import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createApp } from '../app.js';
import { createDatabase } from '../db.js';
import { QueueService } from '../queueService.js';

type Call = (
  url: string,
  method?: string,
  body?: unknown,
  token?: string,
) => Promise<{ status: number; json: any; text: string }>;

interface Ctx {
  call: Call;
  service: QueueService;
}

async function withServer(fn: (ctx: Ctx) => Promise<void>) {
  const db = createDatabase(':memory:');
  const { app, sse, service } = createApp({ db });
  service.updateSettings({ admin_pin: 'adm-teste', staff_pin: 'equipe-teste' });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call: Call = async (url, method = 'GET', body, token) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + url, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      // resposta não-JSON (CSV)
    }
    return { status: res.status, json, text };
  };
  try {
    await fn({ call, service });
  } finally {
    sse.close();
    server.close();
    db.close();
  }
}

async function login(ctx: Ctx, role: 'staff' | 'admin') {
  const pin = role === 'admin' ? 'adm-teste' : 'equipe-teste';
  const res = await ctx.call(`/api/${role}/login`, 'POST', { pin });
  assert.equal(res.status, 200);
  return res.json.token as string;
}

async function callFirstTicket(ctx: Ctx, token: string) {
  await ctx.call('/api/tickets', 'POST', { type: 'common' });
  const counter = ctx.service.listCounters().find((c) => c.station === 'apm')!;
  const res = await ctx.call('/api/stations/apm/call-next', 'POST', { counterId: counter.id }, token);
  assert.equal(res.status, 200);
  return res.json.ticket.id as number;
}

describe('API — segurança e robustez', () => {
  it('exige login para operar as estações e para ler o estado completo', () =>
    withServer(async (ctx) => {
      for (const url of [
        '/api/stations/apm/call-next',
        '/api/tickets/1/recall',
        '/api/tickets/1/complete',
        '/api/tickets/1/absent',
        '/api/tickets/1/requeue',
      ]) {
        assert.equal((await ctx.call(url, 'POST', {})).status, 401, url);
      }
      assert.equal((await ctx.call('/api/staff/state')).status, 401);
      const staff = await login(ctx, 'staff');
      assert.equal((await ctx.call('/api/admin/dashboard', 'GET', undefined, staff)).status, 401);
      const admin = await login(ctx, 'admin');
      assert.equal((await ctx.call('/api/staff/state', 'GET', undefined, admin)).status, 200);
    }));

  it('não expõe nome, observações nem PCD no estado público', () =>
    withServer(async (ctx) => {
      const token = await login(ctx, 'staff');
      const id = await callFirstTicket(ctx, token);
      const body = { studentName: 'Aluno Teste', notes: 'laudo', isPcd: true };
      await ctx.call(`/api/tickets/${id}/complete`, 'POST', body, token);

      const pub = (await ctx.call('/api/state')).json.queues.matricula[0];
      assert.equal(pub.student_name, null);
      assert.equal(pub.notes, null);
      assert.equal(pub.is_pcd, false);

      const full = (await ctx.call('/api/staff/state', 'GET', undefined, token)).json.queues.matricula[0];
      assert.equal(full.student_name, 'Aluno Teste');
      assert.equal(full.is_pcd, true);
    }));

  it('bloqueia tentativas repetidas de PIN', () =>
    withServer(async (ctx) => {
      for (let i = 0; i < 10; i++) {
        assert.equal((await ctx.call('/api/admin/login', 'POST', { pin: 'errado' })).status, 401);
      }
      assert.equal((await ctx.call('/api/admin/login', 'POST', { pin: 'adm-teste' })).status, 429);
      assert.equal((await ctx.call('/api/staff/login', 'POST', { pin: 'equipe-teste' })).status, 429);
    }));

  it('neutraliza fórmulas no CSV', () =>
    withServer(async (ctx) => {
      const token = await login(ctx, 'staff');
      const id = await callFirstTicket(ctx, token);
      await ctx.call(`/api/tickets/${id}/complete`, 'POST', { studentName: '=1+1', notes: '@cmd' }, token);
      const admin = await login(ctx, 'admin');
      const csv = (await ctx.call('/api/admin/export-csv', 'GET', undefined, admin)).text;
      assert.ok(csv.includes(";'=1+1;'@cmd;"), csv);
    }));

  it('responde 400, e não 500, para entradas inválidas', () =>
    withServer(async (ctx) => {
      const token = await login(ctx, 'staff');
      const id = await callFirstTicket(ctx, token);
      assert.equal((await ctx.call('/api/tickets', 'POST', '{quebrado')).status, 400);
      const bad = await ctx.call(`/api/tickets/${id}/complete`, 'POST', { studentName: 123 }, token);
      assert.equal(bad.status, 400);
      const admin = await login(ctx, 'admin');
      assert.equal((await ctx.call('/api/admin/settings', 'PUT', { school_name: 5 }, admin)).status, 400);
    }));

  it('aplica o PIN do ambiente quando a variável muda e preserva o PIN trocado no painel', () => {
    const dir = mkdtempSync(join(tmpdir(), 'senhas-pin-'));
    const previous = process.env.ADMIN_PIN;
    const setEnv = (value: string | undefined) => {
      if (value === undefined) delete process.env.ADMIN_PIN;
      else process.env.ADMIN_PIN = value;
    };
    const boot = (env: string | undefined, check: (service: QueueService) => void) => {
      setEnv(env);
      const db = createDatabase(join(dir, 'senhas.db'));
      try {
        check(new QueueService(db));
      } finally {
        db.close();
      }
    };
    try {
      boot(undefined, (s) => assert.equal(s.verifyAdminPin('1234'), true));
      boot('primeiro-pin', (s) => {
        assert.equal(s.verifyAdminPin('primeiro-pin'), true);
        s.updateSettings({ admin_pin: 'do-painel' });
      });
      boot('primeiro-pin', (s) => assert.equal(s.verifyAdminPin('do-painel'), true));
      boot('segundo-pin', (s) => assert.equal(s.verifyAdminPin('segundo-pin'), true));
    } finally {
      setEnv(previous);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
