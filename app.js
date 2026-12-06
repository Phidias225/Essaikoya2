import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { config } from './config.js';
import { attachUser } from './middleware/auth.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { originCheck } from './middleware/security.js';
import routes from './routes/index.js';

const app = express();
if (config.isProd) app.set('trust proxy', 1); // derrière un reverse proxy (nécessaire pour la limitation par IP)

app.use(helmet());
app.use(express.json({ limit: '100kb' }));
app.use(cookieParser());

// Photos : fichiers statiques. Les photos de démonstration vivent dans uploads/demo.
app.use('/uploads', express.static(config.uploadDir, { maxAge: '7d', index: false }));

app.use('/api', rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: true, legacyHeaders: false }));
app.use('/api', originCheck, attachUser, routes);
app.use('/api', notFoundHandler);

// En production, le même serveur sert le site compilé (npm run build dans frontend/).
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
if (config.isProd && fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}

app.use(errorHandler);
export default app;
