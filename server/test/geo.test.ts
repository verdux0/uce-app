import assert from 'node:assert/strict';
import { after, describe, test } from 'node:test';
import { pool } from '../src/db.ts';
import { setExternalFetch } from '../src/modules/geo/external.ts';
import { parseMapsLink } from '../src/modules/geo/parse.ts';
import { baseUrl, iso, HOUR, tableInput, userWithRoles, useTestApp, withSignatures } from './helpers.ts';

useTestApp();
after(() => setExternalFetch(null));

// JPEG mínimo válido para las pruebas (cabecera FF D8 FF).
const FAKE_JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

/** Simula los servicios externos: nunca se sale a internet en las pruebas. */
function fakeInternet(calls: string[] = []) {
  setExternalFetch(async (url) => {
    calls.push(url);
    if (url.includes('nominatim')) {
      return Response.json([
        {
          display_name: 'Plaza Mayor, Centro, Madrid, España',
          name: 'Plaza Mayor',
          lat: '40.4155',
          lon: '-3.7074',
          address: { square: 'Plaza Mayor', suburb: 'Centro', city: 'Madrid' },
          extratags: { wikidata: 'Q1047373' },
        },
      ]);
    }
    if (url.includes('wikidata.org')) {
      return Response.json({ claims: { P18: [{ mainsnak: { datavalue: { value: 'Plaza Mayor Madrid.jpg' } } }] } });
    }
    if (url.includes('commons.wikimedia.org')) return new Response(new Uint8Array(FAKE_JPEG));
    if (url.includes('maps.app.goo.gl')) {
      return new Response(null, {
        status: 302,
        headers: { location: 'https://www.google.com/maps/place/Plaza/@40.41,-3.70,17z/data=!3d40.4153!4d-3.7071' },
      });
    }
    if (url.includes('tile.openstreetmap.org')) return new Response('PNG');
    return new Response('no', { status: 404 });
  });
  return calls;
}

describe('Enlaces de Google Maps', () => {
  const cases: [string, unknown][] = [
    ['40.4168, -3.7038', { kind: 'coords', lat: 40.4168, lng: -3.7038 }],
    [
      'https://www.google.com/maps/place/Plaza+Mayor/@40.4155,-3.7074,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d40.4153!4d-3.7071',
      { kind: 'coords', lat: 40.4153, lng: -3.7071 },
    ],
    ['https://www.google.com/maps/@40.4155,-3.7074,15z', { kind: 'coords', lat: 40.4155, lng: -3.7074 }],
    ['https://maps.google.com/?q=40.41,-3.70', { kind: 'coords', lat: 40.41, lng: -3.7 }],
    ['https://www.google.es/maps?q=loc:39.47,-0.37', { kind: 'coords', lat: 39.47, lng: -0.37 }],
    ['https://www.google.com/maps/search/?api=1&query=41.38,2.17', { kind: 'coords', lat: 41.38, lng: 2.17 }],
    ['https://www.google.com/maps?q=Plaza+Mayor+Madrid', { kind: 'query', query: 'Plaza Mayor Madrid' }],
    ['https://maps.app.goo.gl/AbCdEf123', { kind: 'short', url: 'https://maps.app.goo.gl/AbCdEf123' }],
    [
      'https://consent.google.com/m?continue=https://www.google.com/maps/@40.1,-3.2,15z',
      { kind: 'coords', lat: 40.1, lng: -3.2 },
    ],
  ];
  for (const [input, expected] of cases) {
    test(input.slice(0, 70), () => assert.deepEqual(parseMapsLink(input), expected));
  }

  test('rechaza enlaces que no son de Google Maps y coordenadas imposibles', () => {
    assert.equal(parseMapsLink('https://evil.example/maps/@40,-3').kind, 'invalid');
    assert.equal(parseMapsLink('https://goo.gl/otra-cosa').kind, 'invalid');
    assert.equal(parseMapsLink('95, 200').kind, 'invalid');
    assert.equal(parseMapsLink('hola').kind, 'invalid');
  });
});

describe('Ubicación de las mesas', () => {
  test('buscar lugar (vía servidor) devuelve zona, dirección y lugar de Wikidata', async () => {
    const calls = fakeInternet();
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.get('/geo/search?q=plaza mayor madrid');
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.places[0].zone, 'Centro');
    assert.equal(res.body.places[0].wikidata, 'Q1047373');
    assert.ok(calls.some((c) => c.includes('countrycodes=es')));
  });

  test('un usuario sin permiso de crear mesas no puede usar el buscador', async () => {
    fakeInternet();
    const user = await userWithRoles(['registered']);
    assert.equal((await user.client.get('/geo/search?q=plaza mayor')).status, 403);
  });

  test('los enlaces cortos se resuelven solo por dominios de Google', async () => {
    fakeInternet();
    const creator = await userWithRoles(['registered', 'table_creator']);
    const ok = await creator.client.get(`/geo/resolve?url=${encodeURIComponent('https://maps.app.goo.gl/AbCd')}`);
    assert.deepEqual(ok.body, { kind: 'coords', lat: 40.4153, lng: -3.7071 });

    setExternalFetch(async () => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }));
    const evil = await creator.client.get(`/geo/resolve?url=${encodeURIComponent('https://maps.app.goo.gl/x')}`);
    assert.equal(evil.status, 400, 'no sigue redirecciones fuera de Google (SSRF)');
  });

  test('guardar con lugar de Wikidata descarga la foto y la sirve la propia app', async () => {
    fakeInternet();
    const creator = await userWithRoles(['registered', 'table_creator']);
    const mapsUrl = 'https://www.google.com/maps/@40.4155,-3.7074,15z';
    const res = await creator.client.post('/tables', tableInput({ lat: 40.4155, lng: -3.7074, mapsUrl, wikidata: 'Q1047373' }));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const t = res.body.table;
    assert.equal(t.mapsUrl, mapsUrl);
    assert.match(t.image.url, new RegExp(`^/api/tables/${t.id}/image`));
    assert.match(t.image.creditUrl, /commons\.wikimedia\.org\/wiki\/File:Plaza_Mayor_Madrid\.jpg/);

    const img = await fetch(baseUrl + t.image.url, { headers: { cookie: creator.client.cookie } });
    assert.equal(img.headers.get('content-type'), 'image/jpeg');

    // Quitar el lugar borra la foto.
    const edited = await creator.client.put(`/tables/${t.id}`, tableInput({ lat: 40.4155, lng: -3.7074 }));
    assert.equal(edited.body.table.image, null);
    assert.match(edited.body.table.mapsUrl, /api=1&query=40.4155,-3.7074/, 'sin enlace guardado se genera uno');
  });

  test('si falla internet la mesa se guarda igual, sin foto', async () => {
    setExternalFetch(async () => {
      throw new Error('sin red');
    });
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ lat: 40.4, lng: -3.7, wikidata: 'Q1' }));
    assert.equal(res.status, 201);
    assert.equal(res.body.table.image, null);
  });

  test('rechaza un enlace que no es de Google Maps', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const res = await creator.client.post('/tables', tableInput({ mapsUrl: 'https://evil.example/x' }));
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.mapsUrl);
  });
});

describe('Campañas: fechas y portada', () => {
  const today = () => new Date().toISOString().slice(0, 10);
  const shift = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);

  test('solo se firma en campañas en curso; las próximas salen en el inicio', async () => {
    await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'signatures_enabled'`);
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const future = (await admin.client.post('/campaigns', { name: 'Futura', startsOn: shift(5), endsOn: shift(30), formSchema: [] })).body.campaign;
    const now = (await admin.client.post('/campaigns', { name: 'Ahora', startsOn: today(), endsOn: shift(3), formSchema: [] })).body.campaign;
    await admin.client.post('/campaigns', { name: 'Pasada', startsOn: shift(-30), endsOn: shift(-1), formSchema: [] });
    assert.equal(future.current, false);
    assert.equal(now.current, true);

    const user = await userWithRoles(['registered', 'affiliate']);
    const list = (await user.client.get('/campaigns')).body.campaigns.map((c: any) => c.name);
    assert.deepEqual(list.sort(), ['Ahora', 'Futura'], 'el inicio muestra en curso y próximas, no las pasadas');
    const current = (await user.client.get('/campaigns?current=1')).body.campaigns.map((c: any) => c.name);
    assert.deepEqual(current, ['Ahora']);

    const creator = await userWithRoles(['registered', 'table_creator']);
    // La mesa recoge firmas para la campaña futura: todavía no se puede firmar.
    const table = (await creator.client.post('/tables', tableInput({ functions: withSignatures(future.id) }))).body.table;
    await user.client.post(`/tables/${table.id}/attend`);
    const res = await user.client.post(`/tables/${table.id}/signatures`, { method: 'digital', data: {} });
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /no está en curso/);
  });

  test('fin anterior al inicio no se acepta', async () => {
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const res = await admin.client.post('/campaigns', { name: 'X', startsOn: shift(5), endsOn: shift(1), formSchema: [] });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.endsOn);
  });

  test('portada: solo imágenes reales y solo signatures.manage', async () => {
    await pool.query(`UPDATE feature_flags SET enabled = true WHERE key = 'signatures_enabled'`);
    const admin = await userWithRoles(['registered', 'admin'], 'Admin');
    const c = (await admin.client.post('/campaigns', { name: 'Con portada', formSchema: [] })).body.campaign;
    const put = (client: { cookie: string }, body: Buffer, type = 'image/jpeg') =>
      fetch(`${baseUrl}/api/campaigns/${c.id}/cover`, {
        method: 'PUT',
        headers: { 'content-type': type, 'x-requested-with': 'uce-app', cookie: client.cookie },
        body: new Uint8Array(body),
      });

    const fake = await put(admin.client, Buffer.from('<script>alert(1)</script>'));
    assert.equal(fake.status, 400, 'un texto disfrazado de JPG se rechaza');

    const ok = await put(admin.client, FAKE_JPEG);
    assert.equal(ok.status, 200);
    const coverUrl = (await ok.json()).campaign.coverUrl;
    assert.match(coverUrl, new RegExp(`/api/campaigns/${c.id}/cover`));

    const user = await userWithRoles(['registered']);
    assert.equal((await put(user.client, FAKE_JPEG)).status, 403);
    const img = await fetch(baseUrl + coverUrl, { headers: { cookie: user.client.cookie } });
    assert.equal(img.headers.get('content-type'), 'image/jpeg');
  });

  test('la mesa próxima sigue sin admitir registros (regresión)', async () => {
    const creator = await userWithRoles(['registered', 'table_creator']);
    const t = (await creator.client.post('/tables', tableInput({ startsAt: iso(HOUR), endsAt: iso(2 * HOUR) }))).body.table;
    assert.equal(t.status, 'upcoming');
  });
});
