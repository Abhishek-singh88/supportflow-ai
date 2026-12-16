import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { createStore } from './services/store.js';
import { createKippsClient } from './services/kippsClient.js';
import { createSupportEngine } from './services/supportEngine.js';
import { createApiRouter } from './routes/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({ persist = true, kippsConfig } = {}) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  const store = createStore({ persist });
  const kipps = createKippsClient(kippsConfig);
  const engine = createSupportEngine({ store, kipps });

  app.use('/api', createApiRouter({ store, kipps, engine }));
  app.use(express.static(path.resolve(__dirname, '../public')));

  app.use((err, _req, res, _next) => {
    console.error('[SupportFlow Error]', err);
    res.status(500).json({ error: err.message || 'Internal Server Error' });
  });

  return { app, store, kipps, engine };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const persist = process.env.STORE_MODE !== 'memory_only';
  const { app } = createApp({ persist });
  app.listen(port, () => {
    console.log(`SupportFlow AI backend running on http://localhost:${port}`);
  });
}
