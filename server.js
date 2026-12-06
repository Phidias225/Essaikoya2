import app from './app.js';
import { config } from './config.js';
import { prisma } from './lib/prisma.js';

const server = app.listen(config.port, () => {
  console.log(`Koya API prête sur http://localhost:${config.port}`);
});

const stop = async () => { server.close(); await prisma.$disconnect(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
