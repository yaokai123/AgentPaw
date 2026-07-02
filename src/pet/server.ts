import express from 'express';
import * as path from 'path';
import { Logger } from '../utils/logger';
import { startCommandSupport, stopCommandSupport } from '../bootstrap/command-support';
import { createPetRouter } from './channel';
import { GracefulShutdown } from '../utils/graceful-shutdown';

const DEFAULT_PORT = 3900;
const DEFAULT_HOST = '127.0.0.1';

export async function startPetServer(port: number = DEFAULT_PORT, host?: string): Promise<void> {
  const app = express();
  const listenHost = host || process.env.XIAOBA_PET_HOST || DEFAULT_HOST;
  const bodyLimit = process.env.XIAOBA_API_BODY_LIMIT || '50mb';
  const frontendPath = path.join(__dirname, '../../dashboard');

  await startCommandSupport();

  app.use(express.json({ limit: bodyLimit }));
  const statusHandler = (_req: express.Request, res: express.Response) => {
    res.json({
      ok: true,
      service: 'pet',
      url: `http://${listenHost}:${port}`,
    });
  };
  app.get('/status', statusHandler);
  app.get('/api/status', statusHandler);
  app.use('/api', createPetRouter());
  app.get('/', (_req, res) => {
    res.sendFile(path.join(frontendPath, 'pet.html'));
  });
  app.use(express.static(frontendPath));

  app.use((_req, res) => {
    res.sendFile(path.join(frontendPath, 'pet.html'));
  });

  GracefulShutdown.addHandler('pet-command-support', async () => {
    await stopCommandSupport();
  });

  const server = app.listen(port, listenHost, () => {
    Logger.success(`\nXiaoBa Pet 已启动`);
    Logger.info(`监听地址: http://${listenHost}:${port}\n`);
  });

  GracefulShutdown.addHandler('pet-http-server', () => new Promise<void>(resolve => {
    server.close(() => resolve());
  }));
}
