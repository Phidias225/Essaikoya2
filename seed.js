// Données de référence (villes, équipements, compte admin) + données de DÉMONSTRATION (hors production).
// Lancement : npm run db:seed
import crypto from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import 'dotenv/config';
import { addDays, toDbDate, todayISO } from '../src/lib/dates.js';

const prisma = new PrismaClient();
const isProd = process.env.NODE_ENV === 'production';
const wantDemo = !isProd && process.env.SEED_DEMO !== 'false';

// Mot de passe des comptes de démonstration. Ce n'est PAS un secret : il est documenté dans le README
// et ces comptes ne sont jamais créés en production.
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';

const AMENITIES = [
  ['wifi', 'Wi-Fi'], ['ac', 'Climatisation'], ['fan', 'Ventilateur'], ['hot_water', 'Eau chaude'],
  ['generator', 'Groupe électrogène (courant permanent)'], ['parking', 'Parking'], ['breakfast', 'Petit-déjeuner'],
  ['restaurant', 'Restaurant'], ['kitchen', 'Cuisine équipée'], ['tv', 'Télévision'],
  ['security', 'Gardien / sécurité 24 h/24'], ['pool', 'Piscine'], ['accessible', 'Accès personnes à mobilité réduite'],
];

async function seedReference() {
  for (const [code, label] of AMENITIES) {
    await prisma.amenity.upsert({ where: { code }, update: { label }, create: { code, label } });
  }
  const city = await prisma.city.upsert({ where: { slug: 'oume' }, update: {}, create: { name: 'Oumé', slug: 'oume' } });

  const adminEmail = (process.env.ADMIN_EMAIL || 'admin@koya.local').toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existing) {
    const generated = !process.env.ADMIN_PASSWORD;
    const adminPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    await prisma.user.create({
      data: { email: adminEmail, name: 'Administrateur Koya', phone: '0000000000', role: 'ADMIN', passwordHash: await bcrypt.hash(adminPassword, 12) },
    });
    console.log(`\nCompte administrateur créé : ${adminEmail}`);
    if (generated) console.log(`Mot de passe généré (affiché une seule fois, notez-le) : ${adminPassword}\n`);
  } else {
    console.log(`Compte administrateur déjà présent : ${adminEmail}`);
  }
  return city;
}

const DEMO = [
  {
    email: 'demo.hotel@koya.test', name: 'Hôte démo (hôtel)', phone: '0700000011', status: 'ACTIVE',
    est: { name: '[Démo] Hôtel Les Manguiers', slug: 'demo-hotel-les-manguiers', type: 'HOTEL', address: 'Quartier administratif, près de la gare routière (adresse fictive)', phone: '0700000011',
      description: 'Établissement fictif créé pour la démonstration de Koya. Il illustre une fiche d’hôtel : chambres simples et climatisées, courant permanent et petit-déjeuner en option.',
      rules: 'Pièce d’identité demandée à l’arrivée. Pas de fêtes dans les chambres. Paiement sur place, à l’arrivée.' },
    amenities: ['wifi', 'ac', 'hot_water', 'generator', 'parking', 'breakfast', 'security'],
    photos: ['batiment-1', 'chambre-1', 'chambre-2'],
    rooms: [
      { name: 'Chambre ventilée', capacityPerRoom: 2, roomCount: 4, pricePerNight: 12000, description: 'Lit double, ventilateur, douche privée.' },
      { name: 'Chambre climatisée', capacityPerRoom: 2, roomCount: 3, pricePerNight: 20000, description: 'Lit double, climatisation, télévision, eau chaude.' },
    ],
  },
  {
    email: 'demo.residence@koya.test', name: 'Hôte démo (résidence)', phone: '0700000012', status: 'ACTIVE',
    est: { name: '[Démo] Résidence Bandama', slug: 'demo-residence-bandama', type: 'RESIDENCE', address: 'Quartier résidentiel, à 5 min du centre (adresse fictive)', phone: '0700000012',
      description: 'Établissement fictif créé pour la démonstration de Koya. Il illustre une résidence meublée avec cuisine, adaptée aux séjours de plusieurs nuits en famille.',
      rules: 'Caution non demandée dans cette démonstration. Check-out avant midi.' },
    amenities: ['wifi', 'ac', 'kitchen', 'generator', 'parking', 'tv'],
    photos: ['batiment-2', 'chambre-3'],
    rooms: [{ name: 'Studio meublé', capacityPerRoom: 3, roomCount: 2, pricePerNight: 25000, description: 'Pièce de vie, coin cuisine, salle d’eau.' }],
  },
  {
    email: 'demo.auberge@koya.test', name: 'Hôte démo (auberge)', phone: '0700000013', status: 'PENDING_REVIEW',
    est: { name: '[Démo] Auberge du Carrefour', slug: 'demo-auberge-du-carrefour', type: 'GUESTHOUSE', address: 'Route principale (adresse fictive)', phone: '0700000013',
      description: 'Établissement fictif en attente de validation, pour montrer le parcours de validation côté administration Koya.',
      rules: 'Arrivée possible jusqu’à 22 h.' },
    amenities: ['fan', 'wifi'],
    photos: ['batiment-3'],
    rooms: [{ name: 'Chambre simple', capacityPerRoom: 1, roomCount: 5, pricePerNight: 8000, description: 'Un lit, ventilateur.' }],
  },
];

async function seedDemo(city) {
  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const amenityByCode = new Map((await prisma.amenity.findMany()).map((a) => [a.code, a.id]));
  const roomIds = [];

  for (const d of DEMO) {
    const user = await prisma.user.upsert({
      where: { email: d.email }, update: {},
      create: { email: d.email, name: d.name, phone: d.phone, role: 'HOST', passwordHash },
    });
    const est = await prisma.establishment.upsert({
      where: { slug: d.est.slug }, update: {},
      create: { ...d.est, ownerId: user.id, cityId: city.id, status: d.status, isDemo: true },
    });
    await prisma.establishmentAmenity.deleteMany({ where: { establishmentId: est.id } });
    await prisma.establishmentAmenity.createMany({ data: d.amenities.map((c) => ({ establishmentId: est.id, amenityId: amenityByCode.get(c) })) });
    if ((await prisma.photo.count({ where: { establishmentId: est.id } })) === 0) {
      await prisma.photo.createMany({
        data: d.photos.map((p, i) => ({
          establishmentId: est.id, url: `/uploads/demo/demo-${p}.svg`, position: i, isDemo: true,
          alt: 'Illustration de démonstration (pas une vraie photo de l’établissement)',
        })),
      });
    }
    if ((await prisma.roomType.count({ where: { establishmentId: est.id } })) === 0) {
      for (const r of d.rooms) {
        const created = await prisma.roomType.create({ data: { ...r, establishmentId: est.id } });
        if (d.status === 'ACTIVE') roomIds.push({ id: created.id, estId: est.id });
      }
    } else if (d.status === 'ACTIVE') {
      for (const r of await prisma.roomType.findMany({ where: { establishmentId: est.id } })) roomIds.push({ id: r.id, estId: est.id });
    }
  }

  const guest = await prisma.user.upsert({
    where: { email: 'demo.voyageur@koya.test' }, update: {},
    create: { email: 'demo.voyageur@koya.test', name: 'Voyageur démo', phone: '0700000020', role: 'GUEST', passwordHash },
  });

  // Quelques demandes de démonstration pour que les tableaux de bord ne soient pas vides.
  if ((await prisma.booking.count({ where: { guestId: guest.id } })) === 0 && roomIds.length >= 2) {
    const today = todayISO();
    const mk = (room, from, to, status, guests = 2) => {
      const nights = (toDbDate(addDays(today, to)) - toDbDate(addDays(today, from))) / 86_400_000;
      return prisma.roomType.findUnique({ where: { id: room.id } }).then((rt) => prisma.booking.create({
        data: {
          guestId: guest.id, roomTypeId: room.id, establishmentId: room.estId,
          checkIn: toDbDate(addDays(today, from)), checkOut: toDbDate(addDays(today, to)),
          rooms: 1, guests, totalPrice: rt.pricePerNight * nights, status,
          guestName: guest.name, guestPhone: guest.phone, note: 'Demande de démonstration.',
          expiresAt: new Date(Date.now() + 48 * 3_600_000), decidedAt: status === 'PENDING' ? null : new Date(),
        },
      }));
    };
    await mk(roomIds[0], 10, 12, 'PENDING');
    await mk(roomIds[1], 20, 23, 'CONFIRMED');
    await mk(roomIds[2], 30, 31, 'PENDING', 3);
  }
  console.log('\nDonnées de DÉMONSTRATION créées (établissements fictifs marqués « Démo »).');
  console.log(`Comptes de test (mot de passe : ${DEMO_PASSWORD}) :`);
  console.log('  Voyageur : demo.voyageur@koya.test');
  console.log('  Hôtel : demo.hotel@koya.test · Résidence : demo.residence@koya.test · Auberge (en attente de validation) : demo.auberge@koya.test\n');
}

try {
  const city = await seedReference();
  if (wantDemo) await seedDemo(city);
  else console.log('Données de démonstration ignorées.');
} finally {
  await prisma.$disconnect();
}
