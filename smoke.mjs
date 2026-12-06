// Test de bout en bout contre un serveur RÉEL (base PostgreSQL + données de démonstration).
// Prérequis : `npm run db:setup` puis `npm run dev:api` dans un autre terminal.
// Lancement : npm --prefix backend run smoke
const BASE = process.env.API_URL || 'http://localhost:4000';
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'Demo1234!';
let passed = 0; let failed = 0;

function client() {
  let cookie = '';
  return async (method, path, body) => {
    const res = await fetch(`${BASE}/api${path}`, {
      method, headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.getSetCookie?.() || [];
    if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
function check(name, condition, detail = '') {
  if (condition) { passed += 1; console.log(`  ✔ ${name}`); } else { failed += 1; console.log(`  ✘ ${name} ${detail}`); }
}
const iso = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const rnd = () => Math.random().toString(36).slice(2, 8);
async function signup(name) {
  const c = client();
  const r = await c('POST', '/auth/register', { name, email: `${name.toLowerCase().replace(/\W/g, '')}.${rnd()}@smoke.test`, phone: '0700000099', password: 'Smoke1234' });
  if (r.status !== 201) throw new Error(`Inscription impossible : ${JSON.stringify(r.data)}`);
  return c;
}
async function login(email) {
  const c = client();
  const r = await c('POST', '/auth/login', { email, password: DEMO_PASSWORD });
  if (r.status !== 200) throw new Error(`Connexion impossible pour ${email} : ${JSON.stringify(r.data)}`);
  return c;
}

console.log(`\nTest de bout en bout sur ${BASE}\n`);
try {
  const anon = client();
  console.log('1. Recherche et fiche (visiteur)');
  const s = await anon('GET', '/establishments?city=oume');
  check('la recherche renvoie des hébergements', s.status === 200 && s.data.results.length >= 2);
  check('sans dates : disponibilité « à confirmer »', s.data.results.every((r) => r.availability === 'TO_CONFIRM'));
  const s2 = await anon('GET', `/establishments?city=oume&checkIn=${iso(40)}&checkOut=${iso(42)}&guests=2`);
  check('avec dates : disponibilité calculée (jamais « à confirmer »)', s2.data.results.every((r) => r.availability !== 'TO_CONFIRM'));
  check('un établissement en attente de validation n’est pas public', !s.data.results.some((r) => r.slug === 'demo-auberge-du-carrefour'));
  const detail = await anon('GET', '/establishments/demo-residence-bandama');
  const studio = detail.data.establishment.roomTypes[0];
  check('la fiche affiche les chambres et ne contient pas de téléphone', studio && detail.data.establishment.phone === undefined);

  console.log('2. Demande de réservation et autorisations');
  const alice = await signup('Alice');
  const bob = await signup('Bob');
  const from = iso(60); const to = iso(62);
  const bad = await alice('POST', '/bookings', { roomTypeId: studio.id, checkIn: to, checkOut: from, rooms: 1, guests: 1, guestName: 'Alice', guestPhone: '0700000099' });
  check('dates incohérentes refusées avec message par champ', bad.status === 400 && bad.data.error.fields.checkOut);
  const tooMany = await alice('POST', '/bookings', { roomTypeId: studio.id, checkIn: from, checkOut: to, rooms: 1, guests: 9, guestName: 'Alice', guestPhone: '0700000099' });
  check('capacité dépassée refusée', tooMany.status === 400 && tooMany.data.error.fields.guests);
  const a = await alice('POST', '/bookings', { roomTypeId: studio.id, checkIn: from, checkOut: to, rooms: 2, guests: 4, guestName: 'Alice', guestPhone: '0700000099', totalPrice: 1 });
  check('la demande est créée', a.status === 201);
  const aView = await alice('GET', `/bookings/${a.data.id}`);
  check('statut « en attente » et prix calculé par le serveur (2 nuits × 2 chambres × 25 000)', aView.data.booking.status === 'PENDING' && aView.data.booking.totalPrice === 100000, JSON.stringify(aView.data.booking));
  const b = await bob('POST', '/bookings', { roomTypeId: studio.id, checkIn: from, checkOut: to, rooms: 1, guests: 2, guestName: 'Bob', guestPhone: '0700000099' });
  check('une 2e demande sur les mêmes dates est acceptée (les demandes ne bloquent rien)', b.status === 201);
  check('un autre voyageur ne peut pas lire la demande', (await bob('GET', `/bookings/${a.data.id}`)).status === 404);
  check('un autre voyageur ne peut pas l’annuler', (await bob('POST', `/bookings/${a.data.id}/cancel`)).status === 404);
  check('un visiteur ne peut pas accéder à l’espace établissement', (await anon('GET', '/host/dashboard')).status === 401);
  check('un voyageur ne peut pas accéder à l’administration', (await alice('GET', '/admin/stats')).status === 403);
  check('un voyageur ne peut pas accéder à l’espace établissement', (await alice('GET', '/host/bookings')).status === 403);

  console.log('3. Espace établissement');
  const owner = await login('demo.residence@koya.test');
  const pending = await owner('GET', '/host/bookings?status=PENDING');
  check('la demande apparaît chez l’établissement', pending.data.bookings.some((x) => x.id === a.data.id));
  check('l’établissement voit le contact du voyageur', pending.data.bookings.find((x) => x.id === a.data.id)?.guest?.phone === '0700000099');
  const other = await login('demo.hotel@koya.test');
  check('un autre établissement ne voit pas cette demande', !(await other('GET', '/host/bookings')).data.bookings.some((x) => x.id === a.data.id));
  check('un autre établissement ne peut pas l’accepter', (await other('POST', `/host/bookings/${a.data.id}/accept`)).status === 404);
  check('un autre établissement ne peut pas toucher aux chambres de l’autre', (await other('PUT', `/host/room-types/${studio.id}`, { name: 'Piraté', capacityPerRoom: 1, roomCount: 1, pricePerNight: 1 })).status === 404);

  console.log('4. Décision et double réservation');
  check('l’acceptation réussit', (await owner('POST', `/host/bookings/${a.data.id}/accept`)).status === 200);
  check('le voyageur voit « confirmée »', (await alice('GET', `/bookings/${a.data.id}`)).data.booking.status === 'CONFIRMED');
  const clash = await owner('POST', `/host/bookings/${b.data.id}/accept`);
  check('la 2e demande ne peut plus être acceptée (plus de chambre libre)', clash.status === 409 && clash.data.error.code === 'NOT_AVAILABLE', JSON.stringify(clash.data));
  const late = await bob('POST', '/bookings', { roomTypeId: studio.id, checkIn: from, checkOut: to, rooms: 1, guests: 1, guestName: 'Bob', guestPhone: '0700000099' });
  check('une nouvelle demande sur ces dates est refusée (complet)', late.status === 409);
  check('l’établissement peut refuser la 2e demande', (await owner('POST', `/host/bookings/${b.data.id}/decline`, { reason: 'Complet' })).status === 200);
  check('le voyageur voit « refusée » avec le motif', (await bob('GET', `/bookings/${b.data.id}`)).data.booking.decisionReason === 'Complet');
  const cancel = await alice('POST', `/bookings/${a.data.id}/cancel`);
  check('le voyageur peut annuler une réservation confirmée (plus de 24 h avant)', cancel.status === 200 && cancel.data.booking.status === 'CANCELLED');
} catch (e) {
  failed += 1;
  console.log(`\n✘ Arrêt : ${e.message}`);
  console.log('  Le serveur est-il lancé, et le seed de démonstration a-t-il été exécuté (npm run db:setup) ?');
}
console.log(`\n${passed} réussi(s), ${failed} échec(s)\n`);
process.exit(failed ? 1 : 0);
