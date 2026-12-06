// Configuration centralisée : tout vient des variables d'environnement.
import 'dotenv/config';
import path from 'node:path';

const isProd = process.env.NODE_ENV === 'production';

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variable d'environnement manquante : ${name}. Copiez backend/.env.example vers backend/.env et complétez-le.`);
  }
  return value;
}

const jwtSecret = required('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('JWT_SECRET doit faire au moins 32 caractères. Voir backend/.env.example pour la commande de génération.');
}

export const config = {
  isProd,
  port: Number(process.env.PORT || 4000),
  jwtSecret,
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  uploadDir: path.resolve(process.env.UPLOAD_DIR || './uploads'),
  cookieName: 'koya_session',
  sessionDays: 7,
};
