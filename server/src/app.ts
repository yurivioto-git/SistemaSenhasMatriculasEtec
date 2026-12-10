import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type { AppDatabase } from './db.js';
import { printEscPosNetwork } from './printer.js';
import { AppError, QueueService, isValidStation } from './queueService.js';
import { SseHub } from './sse.js';
import type { PrintResult, TicketType } from './types.js';

export interface CreateAppOptions {
  db: AppDatabase;
  staticDir?: string;
  port?: number;
}

export function createApp(options: CreateAppOptions) {
  const { db, staticDir, port = 3000 } = options;
  const app = express();
  const service = new QueueService(db);
  const sse = new SseHub();
  // Sessões em memória: um redeploy pede o PIN de novo.
  type Role = 'admin' | 'staff';
  const SESSION_MS = 12 * 60 * 60 * 1000;
  const sessions = new Map<string, { role: Role; expires: number }>();

  // Trava contra adivinhação de PIN: 10 erros por endereço a cada 5 minutos.
  const MAX_FAILURES = 10;
  const FAILURE_WINDOW_MS = 5 * 60 * 1000;
  const failures = new Map<string, { count: number; resetAt: number }>();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });
  app.use(express.json({ limit: '256kb' }));

  const bearerOf = (req: Request) => {
    const header = req.header('authorization') || '';
    return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  };

  const login = (role: Role) => (req: Request, res: Response) => {
    const now = Date.now();
    const key = req.ip || 'desconhecido';
    let entry = failures.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + FAILURE_WINDOW_MS };
      failures.set(key, entry);
    }
    if (entry.count >= MAX_FAILURES) {
      res.status(429).json({ error: 'Muitas tentativas. Aguarde 5 minutos e tente novamente.' });
      return;
    }

    const pin = String(req.body?.pin || '');
    const valid = role === 'admin' ? service.verifyAdminPin(pin) : service.verifyStaffPin(pin);
    if (!valid) {
      entry.count++;
      res.status(401).json({ error: 'PIN incorreto.' });
      return;
    }

    failures.delete(key);
    for (const [token, session] of sessions) {
      if (session.expires <= now) sessions.delete(token);
    }
    const token = crypto.randomBytes(24).toString('hex');
    sessions.set(token, { role, expires: now + SESSION_MS });
    res.json({ token });
  };

  const logout = (req: Request, res: Response) => {
    sessions.delete(bearerOf(req));
    res.json({ ok: true });
  };

  const requireRole =
    (...roles: Role[]) =>
    (req: Request, res: Response, next: NextFunction) => {
      const session = sessions.get(bearerOf(req));
      if (session && session.expires > Date.now() && roles.includes(session.role)) {
        next();
        return;
      }
      res.status(401).json({ error: 'Faça login com o PIN para continuar.' });
    };
  const requireAdmin = requireRole('admin');
  const requireStaff = requireRole('staff', 'admin');

  const broadcastState = () => {
    sse.broadcast('state_changed', service.getPublicState());
  };

  app.get('/api/health', (_req, res) => {
    try {
      db.prepare('SELECT 1 as ok').get();
      res.json({
        status: 'ok',
        db: 'ok',
        uptime: Math.floor(process.uptime()),
      });
    } catch (error) {
      res.status(500).json({
        status: 'error',
        db: 'error',
        error: error instanceof Error ? error.message : 'Database check failed',
      });
    }
  });

  app.get('/api/state', (_req, res) => {
    res.json(service.getPublicState());
  });

  app.get('/api/events', (_req, res) => {
    sse.addClient(res);
  });

  app.post('/api/tickets', async (req, res, next) => {
    try {
      const type = req.body?.type as TicketType;
      const ticket = service.issueTicket(type);
      const settings = service.getSettings();

      let printResult: PrintResult = {
        attempted: false,
        ok: true,
        mode: settings.print_mode,
      };

      if (settings.print_mode === 'network_escpos') {
        const result = await printEscPosNetwork(settings.printer_host, settings.printer_port, {
          schoolName: settings.school_name,
          eventTitle: settings.event_title,
          code: ticket.code,
          type: ticket.type,
          createdAt: ticket.created_at,
          paperWidth: settings.paper_width,
        });
        printResult = {
          attempted: true,
          ok: result.ok,
          mode: 'network_escpos',
          error: result.error,
        };
      }

      broadcastState();
      res.status(201).json({ ticket, printResult });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/staff/login', login('staff'));
  app.post('/api/staff/logout', logout);
  app.get('/api/staff/state', requireStaff, (_req, res) => {
    res.json(service.getStaffState());
  });

  app.post('/api/stations/:station/call-next', requireStaff, (req, res, next) => {
    try {
      const { station } = req.params;
      if (!isValidStation(station)) {
        throw new AppError('Estação inválida.', 400);
      }
      const counterId = Number(req.body?.counterId);
      const result = service.callNext(station, counterId);
      if (!result) {
        res.json({ empty: true, ticket: null, callEvent: null });
        return;
      }

      sse.broadcast('call', result.callEvent);
      broadcastState();
      res.json({ empty: false, ...result });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tickets/:id/recall', requireStaff, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError('ID de senha inválido.', 400);
      }
      const result = service.recallTicket(id);
      sse.broadcast('call', result.callEvent);
      broadcastState();
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tickets/:id/complete', requireStaff, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError('ID de senha inválido.', 400);
      }
      const ticket = service.completeTicket(id, {
        isIntegrado: req.body?.isIntegrado,
        isPcd: req.body?.isPcd,
        studentName: req.body?.studentName,
        notes: req.body?.notes,
        missingDocs: req.body?.missingDocs,
      });
      broadcastState();
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tickets/:id/absent', requireStaff, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError('ID de senha inválido.', 400);
      }
      const ticket = service.markAbsent(id);
      broadcastState();
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tickets/:id/requeue', requireStaff, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new AppError('ID de senha inválido.', 400);
      }
      const ticket = service.requeueAbsent(id);
      broadcastState();
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  // Admin auth
  app.post('/api/admin/login', login('admin'));
  app.post('/api/admin/logout', logout);

  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    res.json(service.getAdminDashboard(port));
  });

  app.put('/api/admin/settings', requireAdmin, (req, res, next) => {
    try {
      const settings = service.updateSettings(req.body || {});
      // Trocar um PIN derruba as outras sessões abertas.
      if (req.body?.admin_pin || req.body?.staff_pin) {
        const current = bearerOf(req);
        for (const token of sessions.keys()) {
          if (token !== current) sessions.delete(token);
        }
      }
      broadcastState();
      res.json({ settings });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/counters', requireAdmin, (req, res, next) => {
    try {
      const counter = service.createCounter(req.body?.station, String(req.body?.name || ''));
      broadcastState();
      res.status(201).json({ counter });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/admin/counters/:id', requireAdmin, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const counter = service.updateCounter(id, {
        name: req.body?.name,
        active: req.body?.active,
      });
      broadcastState();
      res.json({ counter });
    } catch (error) {
      next(error);
    }
  });

  app.delete('/api/admin/counters/:id', requireAdmin, (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const result = service.deleteCounter(id);
      broadcastState();
      res.json(result);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/admin/print-test', requireAdmin, async (_req, res) => {
    const settings = service.getSettings();
    const sample = {
      schoolName: settings.school_name,
      eventTitle: settings.event_title,
      code: 'P-000',
      type: 'preferential' as const,
      createdAt: new Date().toISOString(),
      paperWidth: settings.paper_width,
    };

    if (settings.print_mode === 'network_escpos') {
      const result = await printEscPosNetwork(settings.printer_host, settings.printer_port, sample);
      res.json({
        mode: settings.print_mode,
        ok: result.ok,
        error: result.error,
        sample,
      });
      return;
    }

    res.json({
      mode: settings.print_mode,
      ok: true,
      sample,
    });
  });

  app.get('/api/admin/export-csv', requireAdmin, (_req, res) => {
    const csv = service.exportDayCsv();
    const dateSlug = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="senhas-matricula-${dateSlug}.csv"`);
    res.send(csv);
  });

  app.post('/api/admin/reset-day', requireAdmin, (req, res, next) => {
    try {
      if (String(req.body?.confirm || '').trim().toUpperCase() !== 'ZERAR') {
        throw new AppError('Confirmação inválida. Digite ZERAR para iniciar um novo dia.', 400);
      }
      const settings = service.resetDaySession();
      broadcastState();
      res.json({ settings });
    } catch (error) {
      next(error);
    }
  });

  // Static client bundle & SPA fallback
  if (staticDir && fs.existsSync(staticDir)) {
    const indexHtml = path.join(staticDir, 'index.html');
    app.use(express.static(staticDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (_req, res) => {
      res.sendFile(indexHtml);
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    // Erros de entrada do próprio Express (JSON quebrado, corpo grande demais).
    const status = (err as { status?: number } | null)?.status;
    if (status && status >= 400 && status < 500) {
      res.status(status).json({ error: 'Requisição inválida.' });
      return;
    }
    console.error('[server error]', err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  return { app, service, sse };
}
