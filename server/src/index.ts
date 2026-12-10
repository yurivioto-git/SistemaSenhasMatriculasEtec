import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createDatabase } from './db.js';
import { getLocalNetworkUrls } from './queueService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
const host = process.env.HOST || '0.0.0.0';
const dataDir = path.resolve(process.env.DATA_DIR || path.resolve(process.cwd(), 'data'));
const dbPath = path.join(dataDir, 'senhas.db');
const staticDir = path.resolve(__dirname, '../client');

const db = createDatabase(dbPath);
const { app, sse } = createApp({ db, staticDir, port });

const server = app.listen(port, host, () => {
  const urls = getLocalNetworkUrls(port);
  console.log('==============================================================');
  console.log(' Sistema de Senhas de Matrícula - Servidor Iniciado');
  console.log(` Banco de dados: ${dbPath}`);
  console.log(` Local:          http://localhost:${port}`);
  for (const url of urls) {
    console.log(` Rede da Escola: ${url}`);
  }
  console.log('--------------------------------------------------------------');
  console.log(' Rotas:');
  console.log('   /            Hub inicial');
  console.log('   /totem       Terminal de emissão (Entrada + Impressora)');
  console.log('   /tv          Painel da TV (Sala de espera)');
  console.log('   /atendimento Estações dos funcionários');
  console.log('   /admin       Painel administrativo');
  console.log('==============================================================');
});

const shutdown = (signal: string) => {
  console.log(`\nRecebido ${signal}, encerrando servidor com segurança...`);
  sse.close();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
