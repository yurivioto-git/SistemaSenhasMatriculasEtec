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
  const adminTokens = new Set<string>();

  app.use(express.json({ limit: '256kb' }));

  const broadcastState = () => {
    sse.broadcast('state_changed', service.getPublicState());
  };

  const requireAdmin = (req: Request, res: Response, next: NextFunction) => {
    const authHeader = req.header('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const pinHeader = (req.header('x-admin-pin') || '').trim();

    if ((bearer && adminTokens.has(bearer)) || (pinHeader && service.verifyAdminPin(pinHeader))) {
      next();
      return;
    }

    res.status(401).json({ error: 'Autenticação administrativa necessária.' });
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

  app.post('/api/stations/:station/call-next', (req, res, next) => {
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

  app.post('/api/tickets/:id/recall', (req, res, next) => {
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

  app.post('/api/tickets/:id/complete', (req, res, next) => {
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
      });
      broadcastState();
      res.json({ ticket });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/tickets/:id/absent', (req, res, next) => {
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

  app.post('/api/tickets/:id/requeue', (req, res, next) => {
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
  app.post('/api/admin/login', (req, res) => {
    const pin = String(req.body?.pin || '');
    if (!service.verifyAdminPin(pin)) {
      res.status(401).json({ error: 'PIN administrativo incorreto.' });
      return;
    }
    const token = crypto.randomBytes(24).toString('hex');
    adminTokens.add(token);
    res.json({ token });
  });

  app.post('/api/admin/logout', (req, res) => {
    const authHeader = req.header('authorization') || '';
    const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (bearer) {
      adminTokens.delete(bearer);
    }
    res.json({ ok: true });
  });

  app.get('/api/admin/dashboard', requireAdmin, (_req, res) => {
    res.json(service.getAdminDashboard(port));
  });

  app.put('/api/admin/settings', requireAdmin, (req, res, next) => {
    try {
      const settings = service.updateSettings(req.body || {});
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
    console.error('[server error]', err);
    res.status(500).json({ error: 'Erro interno do servidor.' });
  });

  return { app, service, sse };
}
