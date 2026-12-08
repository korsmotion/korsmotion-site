// Kors Motion CMS Worker
// Handles /api/data (GET) and /api/save (POST)
// KV binding: KORSMOTION_DATA

const ADMIN_PASSWORD = 'korsmotion2026';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Admin-Password',
};

const SKIP_EXTENSIONS = ['js', 'css', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'svg', 'woff', 'woff2', 'mp4', 'webm'];

const MIME_BY_EXT = {
  webm: 'video/webm',
  mp4: 'video/mp4',
  gif: 'image/gif',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

function mimeFromPath(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  return MIME_BY_EXT[ext] || 'application/octet-stream';
}

function isMediaPath(path) {
  const ext = (path.split('.').pop() || '').toLowerCase();
  return ext in MIME_BY_EXT;
}

function normalizeFilePath(path) {
  return String(path || '')
    .replace(/^site-cloudflare\//, '')
    .replace(/^\//, '');
}

function kvFileKey(path) {
  return `file:${normalizeFilePath(path)}`;
}

function parseKvFileRaw(raw, path) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.data === 'string') {
        return {
          mime: parsed.mime || parsed.contentType || mimeFromPath(path),
          data: parsed.data,
        };
      }
      if (typeof parsed.base64 === 'string') {
        return {
          mime: parsed.mime || parsed.contentType || mimeFromPath(path),
          data: parsed.base64,
        };
      }
    }
  } catch (_) {}
  return { mime: mimeFromPath(path), data: raw };
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function kvFileResponse(file, path) {
  const mime = file.mime || mimeFromPath(path);
  const bytes = base64ToBytes(file.data);
  return new Response(bytes, {
    headers: {
      'Content-Type': mime,
      'Cache-Control': 'public, max-age=3600',
    },
  });
}

async function getKvFile(env, path) {
  const normalized = normalizeFilePath(path);
  const keys = [kvFileKey(normalized), normalized, `media:${normalized}`];
  for (const key of keys) {
    const raw = await env.KORSMOTION_DATA.get(key);
    if (raw) return parseKvFileRaw(raw, normalized);
  }
  return null;
}

async function putKvFile(env, path, mime, dataB64) {
  const normalized = normalizeFilePath(path);
  const payload = JSON.stringify({
    mime: mime || mimeFromPath(normalized),
    data: dataB64,
  });
  await env.KORSMOTION_DATA.put(kvFileKey(normalized), payload);
  return { path: normalized, mime: mime || mimeFromPath(normalized) };
}

async function serveKvFileIfPresent(env, pathname) {
  const path = normalizeFilePath(pathname);
  if (!path || path.startsWith('api/')) return null;
  const file = await getKvFile(env, path);
  if (!file?.data) return null;
  return kvFileResponse(file, path);
}

async function serveAssetOrKv(request, env) {
  const url = new URL(request.url);
  const path = normalizeFilePath(url.pathname);

  if (request.method === 'GET' && isMediaPath(path)) {
    const kvRes = await serveKvFileIfPresent(env, url.pathname);
    if (kvRes) return kvRes;
  }

  const assetRes = await env.ASSETS.fetch(request);

  if (
    request.method === 'GET' &&
    isMediaPath(path) &&
    assetRes.headers.get('Content-Type')?.includes('text/html')
  ) {
    const kvRes = await serveKvFileIfPresent(env, url.pathname);
    if (kvRes) return kvRes;
  }

  return assetRes;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

function shouldSkipTracking(pathname) {
  if (pathname.startsWith('/api/')) return true;
  if (pathname.startsWith('/admin')) return true;
  if (pathname.startsWith('/homevault-admin')) return true;
  const dot = pathname.lastIndexOf('.');
  if (dot === -1) return false;
  return SKIP_EXTENSIONS.includes(pathname.slice(dot + 1).toLowerCase());
}

async function trackVisitor(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return;
  if (shouldSkipTracking(url.pathname)) return;

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const today = new Date().toISOString().split('T')[0];
  const visitKey = `visit:${today}:${ip.slice(0, 8)}`;

  if (await env.KORSMOTION_DATA.get(visitKey)) return;
  await env.KORSMOTION_DATA.put(visitKey, '1', { expirationTtl: 86400 });
}

const DEFAULT_PROJECTS = { projects: [] };
const DEFAULT_SETTINGS = {
  show_portfolio_section: true,
  show_services_section: true,
  show_dev_section: false,
  show_reviews_section: true,
  show_hero_section: true,
  apps: [],
};

const DEFAULT_REVIEWS = {
  reviews: [
    { id: 'rev_seed_1', name: 'Alex Weber', role: 'Co-founder, Apex Core', text: '«Sergej hat unsere Logo-Animation in einer Woche erstellt — sieht aus wie ein Kinofilm.»', stars: 5, date: '2024-06-12', status: 'approved' },
    { id: 'rev_seed_2', name: 'Maria Klein', role: 'Marketing Director', text: '«Ein Profi auf höchstem Niveau. Versteht die Aufgabe auf Anhieb.»', stars: 5, date: '2024-08-03', status: 'approved' },
    { id: 'rev_seed_3', name: 'Daniel Roth', role: 'Brand Director', text: '«Ideales Ergebnis vom ersten Versuch. Keine endlosen Korrekturen.»', stars: 5, date: '2024-10-21', status: 'approved' },
  ],
};

const SEED_REVIEW_TEXTS = {
  rev_seed_1: '«Sergej hat unsere Logo-Animation in einer Woche erstellt — sieht aus wie ein Kinofilm.»',
  rev_seed_2: '«Ein Profi auf höchstem Niveau. Versteht die Aufgabe auf Anhieb.»',
  rev_seed_3: '«Ideales Ergebnis vom ersten Versuch. Keine endlosen Korrekturen.»',
};

function isBlockedReview(review) {
  const name = (review?.name || '').trim().toLowerCase();
  const role = (review?.role || '').trim().toLowerCase();
  return name === 'sergej korsakov' && (role.includes('bauinginier') || role.includes('bauingenieur'));
}

function sanitizeReviewsList(reviews) {
  return (Array.isArray(reviews) ? reviews : [])
    .filter(r => !isBlockedReview(r))
    .map(r => (SEED_REVIEW_TEXTS[r.id] ? { ...r, text: SEED_REVIEW_TEXTS[r.id] } : r));
}

const DEFAULT_HERO = {
  show: true,
  media: '',
  cardMedia: '',
  mediaOpacity: 44,
  content: {
    de: { badge: 'Motion Design Studio · Schweiz', title: 'Bewegung, die<br><em>eindruckt</em>', subtitle: 'Kors Motion ist Ihr Spezialist für Motion Design.', btn1Text: 'Projekt anfragen', btn1Link: '#contact', btn2Text: 'Portfolio ansehen', btn2Link: '#portfolio' },
    en: { badge: 'Motion Design Studio · Switzerland', title: 'Motion<br>that <em>resonates</em>', subtitle: 'Kors Motion is a premium motion design studio.', btn1Text: 'Discuss a project', btn1Link: '#contact', btn2Text: 'View portfolio', btn2Link: '#portfolio' },
    ru: { badge: 'Студия моушн-дизайна · Швейцария', title: 'Движение,<br>которое <em>запоминается</em>', subtitle: 'Kors Motion — студия моушн-дизайна.', btn1Text: 'Обсудить проект', btn1Link: '#contact', btn2Text: 'Смотреть работы', btn2Link: '#portfolio' },
    fr: { badge: 'Studio de Motion Design · Suisse', title: 'Un mouvement<br>qui <em>marque les esprits</em>', subtitle: 'Kors Motion est un studio de motion design.', btn1Text: 'Discuter d\'un projet', btn1Link: '#contact', btn2Text: 'Voir le portfolio', btn2Link: '#portfolio' },
    it: { badge: 'Studio di Motion Design · Svizzera', title: 'Un movimento<br>che <em>lascia il segno</em>', subtitle: 'Kors Motion è uno studio di motion design.', btn1Text: 'Parliamo del progetto', btn1Link: '#contact', btn2Text: 'Vedi il portfolio', btn2Link: '#portfolio' },
  },
};

function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    show_portfolio_section: s.show_portfolio_section === false ? false : true,
    show_services_section: s.show_services_section === false ? false : true,
    show_dev_section: s.show_dev_section === true,
    show_reviews_section: s.show_reviews_section === false ? false : true,
    show_hero_section: s.show_hero_section === false ? false : true,
    apps: Array.isArray(s.apps) ? s.apps : DEFAULT_SETTINGS.apps,
    ui: s.ui && typeof s.ui === 'object' ? s.ui : {},
  };
}

async function applySectionFlags(env, settings) {
  const [portfolio, services, dev, reviews, hero] = await Promise.all([
    env.KORSMOTION_DATA.get('flag:portfolio'),
    env.KORSMOTION_DATA.get('flag:services'),
    env.KORSMOTION_DATA.get('flag:dev'),
    env.KORSMOTION_DATA.get('flag:reviews'),
    env.KORSMOTION_DATA.get('flag:hero'),
  ]);
  if (portfolio !== null) settings.show_portfolio_section = portfolio === '1';
  if (services !== null) settings.show_services_section = services === '1';
  if (dev !== null) settings.show_dev_section = dev === '1';
  if (reviews !== null) settings.show_reviews_section = reviews === '1';
  if (hero !== null) settings.show_hero_section = hero === '1';
  return settings;
}

function sectionVisibilityPayload(settings) {
  return {
    portfolio: settings.show_portfolio_section !== false,
    services: settings.show_services_section !== false,
    development: !!settings.show_dev_section,
    reviews: settings.show_reviews_section !== false,
    hero: settings.show_hero_section !== false,
  };
}

async function persistSectionFlags(env, settings) {
  return Promise.all([
    env.KORSMOTION_DATA.put('flag:portfolio', settings.show_portfolio_section === false ? '0' : '1'),
    env.KORSMOTION_DATA.put('flag:services', settings.show_services_section === false ? '0' : '1'),
    env.KORSMOTION_DATA.put('flag:dev', settings.show_dev_section ? '1' : '0'),
    env.KORSMOTION_DATA.put('flag:reviews', settings.show_reviews_section === false ? '0' : '1'),
    env.KORSMOTION_DATA.put('flag:hero', settings.show_hero_section === false ? '0' : '1'),
  ]);
}

function normalizeReviews(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const reviews = Array.isArray(data.reviews) ? data.reviews : DEFAULT_REVIEWS.reviews;
  return { reviews: sanitizeReviewsList(reviews) };
}

const REC_TARGET_APPS = ['tv_sleep_timer', 'korsmotion_tv'];

function defaultRecStats() {
  return {
    tv_sleep_timer: { downloads: 0, activeUsers: 0 },
    korsmotion_tv: { downloads: 0, activeUsers: 0 },
  };
}

function normalizeRecStats(raw) {
  const base = defaultRecStats();
  const src = raw && typeof raw === 'object' ? raw : {};
  for (const app of REC_TARGET_APPS) {
    const row = src[app] && typeof src[app] === 'object' ? src[app] : {};
    base[app] = {
      downloads: Math.max(0, parseInt(row.downloads, 10) || 0),
      activeUsers: Math.max(0, parseInt(row.activeUsers, 10) || 0),
    };
  }
  return base;
}

function normalizeRecommendationCard(c, index) {
  const item = c && typeof c === 'object' ? c : {};
  const target = String(item.targetApp || '').trim();
  return {
    id: String(item.id || `rec_${Date.now().toString(36)}_${index}`),
    title: String(item.title || '').trim(),
    description: String(item.description || '').trim(),
    imageUrl: String(item.imageUrl || item.image || '').trim(),
    videoUrl: String(item.videoUrl || item.video || '').trim(),
    buttonLabel: String(item.buttonLabel || '').trim(),
    buttonUrl: String(item.buttonUrl || item.actionUrl || '').trim(),
    targetApp: REC_TARGET_APPS.includes(target) ? target : 'tv_sleep_timer',
    sortOrder: Number.isFinite(Number(item.sortOrder)) ? Number(item.sortOrder) : index,
    active: item.active !== false,
  };
}

function normalizeRecommendations(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const cards = Array.isArray(data.cards) ? data.cards.map(normalizeRecommendationCard) : [];
  return { cards, stats: normalizeRecStats(data.stats) };
}

function absoluteMediaUrl(request, path) {
  if (!path) return '';
  if (/^(https?:\/\/|data:)/i.test(path)) return path;
  try {
    const origin = new URL(request.url).origin;
    return `${origin}/${String(path).replace(/^\.?\//, '')}`;
  } catch {
    return path;
  }
}

function publicRecommendationCard(card, request) {
  return {
    id: card.id,
    title: card.title,
    description: card.description,
    imageUrl: absoluteMediaUrl(request, card.imageUrl),
    videoUrl: absoluteMediaUrl(request, card.videoUrl),
    buttonLabel: card.buttonLabel,
    buttonUrl: card.buttonUrl,
    targetApp: card.targetApp,
    sortOrder: card.sortOrder,
  };
}

function normalizeHero(raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  const opacity = Number(data.mediaOpacity);
  return {
    show: data.show !== false,
    media: typeof data.media === 'string' ? data.media : '',
    cardMedia: typeof data.cardMedia === 'string' ? data.cardMedia : '',
    mediaOpacity: Number.isFinite(opacity) ? Math.min(100, Math.max(0, Math.round(opacity))) : 44,
    content: { ...DEFAULT_HERO.content, ...(data.content || {}) },
  };
}

const LAGER_KV = {
  parts: 'lager4og:parts',
  employees: 'lager4og:employees',
  log: 'lager4og:log',
  categories: 'lager4og:categories',
  machines: 'lager4og:machines',
};
const LAGER_DEFAULT_CATEGORIES = [
  'Sensor', 'Pneumatik', 'Dichtung', 'Vakuum', 'Antrieb', 'Elektrik', 'Befestigung', 'Kupplung', 'Sonstiges',
];
const LAGER_DEFAULT_MACHINES = [
  'Waldner 19.2', 'Bemasor Klär', 'Druckner 15.2', 'Rotary',
  'Station 2', '10.2', '10.3', '10.3-2', 'Sonstiges',
];
const LAGER_PHOTO_TTL = 300;

function lagerPhotoKey(sessionId, slot) {
  const s = parseInt(slot, 10);
  if (s >= 1 && s <= 3) return `lager4og:photo:${sessionId}:${s}`;
  return `lager4og:photo:${sessionId}`;
}

function isValidLagerSessionId(id) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(id || ''));
}

function isAdminRequest(request, body) {
  const hdr = request.headers.get('X-Admin-Password');
  const pwd = body?.password;
  return hdr === ADMIN_PASSWORD || pwd === ADMIN_PASSWORD;
}

async function getLagerParts(env) {
  const raw = await env.KORSMOTION_DATA.get(LAGER_KV.parts);
  const arr = raw ? JSON.parse(raw) : [];
  return Array.isArray(arr) ? arr : [];
}

async function putLagerParts(env, parts) {
  await env.KORSMOTION_DATA.put(LAGER_KV.parts, JSON.stringify(parts));
}

async function getLagerEmployees(env) {
  const raw = await env.KORSMOTION_DATA.get(LAGER_KV.employees);
  const arr = raw ? JSON.parse(raw) : [];
  return Array.isArray(arr) ? arr : [];
}

async function putLagerEmployees(env, employees) {
  await env.KORSMOTION_DATA.put(LAGER_KV.employees, JSON.stringify(employees));
}

async function getLagerLog(env) {
  const raw = await env.KORSMOTION_DATA.get(LAGER_KV.log);
  const arr = raw ? JSON.parse(raw) : [];
  return Array.isArray(arr) ? arr : [];
}

async function putLagerLog(env, log) {
  await env.KORSMOTION_DATA.put(LAGER_KV.log, JSON.stringify(log));
}

function normalizeLagerStringList(arr, defaults) {
  if (!Array.isArray(arr) || !arr.length) return [...defaults];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const s = String(item || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s);
  }
  return out.length ? out : [...defaults];
}

async function getLagerCategories(env) {
  const raw = await env.KORSMOTION_DATA.get(LAGER_KV.categories);
  if (!raw) return [...LAGER_DEFAULT_CATEGORIES];
  try {
    return normalizeLagerStringList(JSON.parse(raw), LAGER_DEFAULT_CATEGORIES);
  } catch {
    return [...LAGER_DEFAULT_CATEGORIES];
  }
}

async function putLagerCategories(env, categories) {
  const list = normalizeLagerStringList(categories, LAGER_DEFAULT_CATEGORIES);
  await env.KORSMOTION_DATA.put(LAGER_KV.categories, JSON.stringify(list));
}

async function getLagerMachines(env) {
  const raw = await env.KORSMOTION_DATA.get(LAGER_KV.machines);
  if (!raw) return [...LAGER_DEFAULT_MACHINES];
  try {
    return normalizeLagerStringList(JSON.parse(raw), LAGER_DEFAULT_MACHINES);
  } catch {
    return [...LAGER_DEFAULT_MACHINES];
  }
}

async function putLagerMachines(env, machines) {
  const list = normalizeLagerStringList(machines, LAGER_DEFAULT_MACHINES);
  await env.KORSMOTION_DATA.put(LAGER_KV.machines, JSON.stringify(list));
}

function normalizeLagerPhotos(p) {
  const photos = [null, null, null];
  if (p && Array.isArray(p.photos)) {
    for (let i = 0; i < 3; i++) {
      const v = p.photos[i];
      photos[i] = typeof v === 'string' && v ? v : null;
    }
  } else if (p && p.photo && typeof p.photo === 'string') {
    photos[0] = p.photo;
  }
  return photos;
}

function normalizeLagerPart(raw, fallbackId) {
  const p = raw && typeof raw === 'object' ? raw : {};
  const id = parseInt(p.id, 10) || fallbackId || 0;
  const photos = normalizeLagerPhotos(p);
  return {
    id,
    name: String(p.name || '').trim(),
    type: String(p.type || '').trim(),
    category: String(p.category || '').trim(),
    nr: String(p.nr || '—').trim() || '—',
    location: String(p.location || '').trim(),
    bestNr: String(p.bestNr || '—').trim() || '—',
    bestand: Math.max(0, parseInt(p.bestand, 10) || 0),
    minBestand: Math.max(0, parseInt(p.minBestand, 10) || 0),
    machines: Array.isArray(p.machines) ? p.machines.map(String) : [],
    desc: String(p.desc || '').trim(),
    photos,
    photo: photos[0],
    keywords: Array.isArray(p.keywords) ? p.keywords.map(String) : [],
  };
}

function normalizeLagerEmployee(raw, fallbackId) {
  const e = raw && typeof raw === 'object' ? raw : {};
  const id = parseInt(e.id, 10) || fallbackId || 0;
  return {
    id,
    badge4: String(e.badge4 || '').trim().replace(/\D/g, '').slice(0, 4),
    name: String(e.name || '').trim(),
    role: String(e.role || '').trim(),
  };
}

function nextLagerId(items) {
  let max = 0;
  items.forEach(item => {
    const n = parseInt(item.id, 10);
    if (Number.isFinite(n) && n > max) max = n;
  });
  return max + 1;
}

const FORMSPREE_CALCULATOR_ID = 'xpqbjznb';

const CALC_SUCCESS_MSG = {
  ru: 'Спасибо! Мы свяжемся с вами в течение 24 часов.',
  de: 'Danke! Wir melden uns innerhalb von 24 Stunden.',
  en: 'Thank you! We will contact you within 24 hours.',
  fr: 'Merci ! Nous vous contacterons dans les 24 heures.',
  it: 'Grazie! Vi contatteremo entro 24 ore.',
};

function normalizeCalculator(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.groups)) {
    return { visible: false, groups: [] };
  }
  return {
    visible: data.visible === true,
    groups: data.groups,
  };
}

async function loadCalculatorDefault(env, request) {
  const defUrl = new URL(request.url);
  defUrl.pathname = '/data/calculator-default.json';
  defUrl.search = '';
  try {
    const res = await env.ASSETS.fetch(defUrl.toString());
    if (res.ok) return normalizeCalculator(await res.json());
  } catch (_) {}
  return { visible: false, groups: [] };
}

const CONNECT_TARGET = 'https://center.korsmotion.ch/connect';

function connectRedirect(url) {
  const target = new URL(CONNECT_TARGET);
  const raw = (url.searchParams.get('code') || '').toUpperCase().replace(/[\s-]/g, '');
  if (/^[A-Z2-9]{8}$/.test(raw)) target.searchParams.set('code', raw.slice(0, 4) + '-' + raw.slice(4));
  const lang = (url.searchParams.get('lang') || '').toLowerCase();
  if (['ru', 'en', 'de'].includes(lang)) target.searchParams.set('lang', lang);
  return new Response(null, { status: 302, headers: { Location: target.toString(), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // CONNECT-1: korsmotion.ch/connect is the short address shown on the TV apps (KM TV, Kors Presentation).
    // Only a 302 to the Kors Center code entry; a valid TV code and the language are passed on, nothing else.
    if (url.pathname === '/connect' || url.pathname === '/connect/') return connectRedirect(url);

    ctx.waitUntil(trackVisitor(request, env));

    // Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS });
    }

    // GET /api/data — load projects + settings from KV, or a single key via ?key=
    if (url.pathname === '/api/data' && request.method === 'GET') {
      const kvKey = url.searchParams.get('key');
      if (kvKey) {
        const raw = await env.KORSMOTION_DATA.get(kvKey);
        let value = null;
        if (raw) {
          try {
            value = JSON.parse(raw);
          } catch {
            value = raw;
          }
        }
        return json({ key: kvKey, value });
      }

      const [pRaw, sRaw] = await Promise.all([
        env.KORSMOTION_DATA.get('projects'),
        env.KORSMOTION_DATA.get('settings'),
      ]);
      const projects = pRaw ? JSON.parse(pRaw) : DEFAULT_PROJECTS;
      let settings = normalizeSettings(sRaw ? JSON.parse(sRaw) : {});
      settings = await applySectionFlags(env, settings);
      return json({ projects, settings, sectionVisibility: sectionVisibilityPayload(settings) });
    }

    // POST /api/save — save projects + settings to KV, or a generic key/value pair
    if (url.pathname === '/api/save' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }

      if (body.key != null && body.value !== undefined) {
        const key = String(body.key);
        const ordersKey = 'bestellungen:waldner_10_3:orders';
        if (key !== ordersKey && body.password !== ADMIN_PASSWORD) {
          return json({ error: 'Unauthorized' }, 401);
        }
        if (key.startsWith('file:') || key.startsWith('media:')) {
          const filePath = key.replace(/^(file:|media:)/, '');
          const mime = body.mime || body.contentType || mimeFromPath(filePath);
          const dataB64 = typeof body.value === 'string'
            ? body.value
            : (body.value?.data || body.value?.base64 || '');
          if (!dataB64) return json({ error: 'File data required' }, 400);
          const saved = await putKvFile(env, filePath, mime, dataB64);
          return json({ ok: true, ...saved });
        }
        const val = typeof body.value === 'string' ? body.value : JSON.stringify(body.value);
        await env.KORSMOTION_DATA.put(key, val);
        return json({ ok: true });
      }

      if (body.password !== ADMIN_PASSWORD) {
        return json({ error: 'Unauthorized' }, 401);
      }

      const settings = normalizeSettings(body.settings);
      await Promise.all([
        env.KORSMOTION_DATA.put('projects', JSON.stringify(body.projects)),
        env.KORSMOTION_DATA.put('settings', JSON.stringify(settings)),
        persistSectionFlags(env, settings),
      ]);

      return json({ ok: true, sectionVisibility: sectionVisibilityPayload(settings) });
    }

    // GET /api/analytics — unique visitors from KV visit keys
    if (url.pathname === '/api/analytics' && request.method === 'GET') {
      const auth = request.headers.get('X-Admin-Password');
      if (auth !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);

      try {
        const now = new Date();
        const today = now.toISOString().split('T')[0];
        const since7 = new Date(now - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const since30 = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

        const list = await env.KORSMOTION_DATA.list({ prefix: 'visit:' });
        const keys = list.keys.map(k => k.name);

        const todayCount = keys.filter(k => k.startsWith(`visit:${today}`)).length;
        const weekCount = keys.filter(k => {
          const d = k.split(':')[1];
          return d >= since7 && d <= today;
        }).length;
        const monthCount = keys.filter(k => {
          const d = k.split(':')[1];
          return d >= since30 && d <= today;
        }).length;

        return json({
          data: {
            viewer: {
              accounts: [{
                todayViews: [{ sum: { count: todayCount } }],
                week: [{ sum: { count: weekCount } }],
                total: [{ sum: { count: monthCount } }],
              }],
            },
          },
        });
      } catch (e) {
        return json({ error: e.message }, 500);
      }
    }

    // GET /api/services — load services from KV
    if (url.pathname === '/api/services' && request.method === 'GET') {
      const [raw, sRaw] = await Promise.all([
        env.KORSMOTION_DATA.get('services_data'),
        env.KORSMOTION_DATA.get('settings'),
      ]);
      const data = raw ? JSON.parse(raw) : { services: [] };
      let settings = normalizeSettings(sRaw ? JSON.parse(sRaw) : {});
      settings = await applySectionFlags(env, settings);
      return json({
        services: data.services || [],
        show_services_section: settings.show_services_section !== false,
        sectionVisibility: sectionVisibilityPayload(settings),
      });
    }

    // POST /api/services — save services to KV
    if (url.pathname === '/api/services' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }

      if (body.password !== ADMIN_PASSWORD) {
        return json({ error: 'Unauthorized' }, 401);
      }

      await env.KORSMOTION_DATA.put('services_data', JSON.stringify({ services: body.services }));
      return json({ ok: true });
    }

    // GET /api/reviews — approved for site; all for admin (X-Admin-Password)
    if (url.pathname === '/api/reviews' && request.method === 'GET') {
      const raw = await env.KORSMOTION_DATA.get('reviews_data');
      const data = normalizeReviews(raw ? JSON.parse(raw) : {});
      const isAdmin = request.headers.get('X-Admin-Password') === ADMIN_PASSWORD;
      const reviews = isAdmin
        ? data.reviews
        : data.reviews.filter(r => r.status === 'approved');
      return json({ reviews });
    }

    // POST /api/reviews — public submit OR admin save
    if (url.pathname === '/api/reviews' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }

      if (body.password === ADMIN_PASSWORD && Array.isArray(body.reviews)) {
        await env.KORSMOTION_DATA.put('reviews_data', JSON.stringify({ reviews: body.reviews }));
        return json({ ok: true });
      }

      const name = (body.name || '').trim();
      const text = (body.text || '').trim();
      if (!name || !text) return json({ error: 'Name and text required' }, 400);

      const raw = await env.KORSMOTION_DATA.get('reviews_data');
      const data = normalizeReviews(raw ? JSON.parse(raw) : {});
      const review = {
        id: 'rev_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name,
        role: (body.role || '').trim(),
        text,
        stars: Math.min(5, Math.max(1, parseInt(body.stars, 10) || 5)),
        date: new Date().toISOString().split('T')[0],
        status: 'pending',
      };
      data.reviews.unshift(review);
      await env.KORSMOTION_DATA.put('reviews_data', JSON.stringify(data));
      return json({ ok: true, id: review.id });
    }

    // GET /api/hero
    if (url.pathname === '/api/hero' && request.method === 'GET') {
      const raw = await env.KORSMOTION_DATA.get('hero_data');
      return json(normalizeHero(raw ? JSON.parse(raw) : {}));
    }

    // GET /api/calculator
    if (url.pathname === '/api/calculator' && request.method === 'GET') {
      const raw = await env.KORSMOTION_DATA.get('calculator_data');
      if (raw) return json(normalizeCalculator(JSON.parse(raw)));
      return json(await loadCalculatorDefault(env, request));
    }

    // GET /api/recommendations — public feed (?app=) or full admin list
    if (url.pathname === '/api/recommendations' && request.method === 'GET') {
      const raw = await env.KORSMOTION_DATA.get('recommendations_feed');
      const data = normalizeRecommendations(raw ? JSON.parse(raw) : {});
      const isAdmin = request.headers.get('X-Admin-Password') === ADMIN_PASSWORD;
      const appFilter = (url.searchParams.get('app') || '').trim();

      if (isAdmin && !appFilter) {
        return json(data);
      }

      let cards = data.cards.filter(c => c.active);
      if (appFilter) cards = cards.filter(c => c.targetApp === appFilter);
      cards = cards
        .slice()
        .sort((a, b) => (a.sortOrder - b.sortOrder) || a.title.localeCompare(b.title))
        .map(c => publicRecommendationCard(c, request));

      const payload = { cards, app: appFilter || null };
      if (isAdmin) payload.stats = data.stats;
      return json(payload);
    }

    // POST /api/recommendations — admin save
    if (url.pathname === '/api/recommendations' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }
      if (body.password !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);
      const feed = normalizeRecommendations({
        cards: body.cards,
        stats: body.stats,
      });
      await env.KORSMOTION_DATA.put('recommendations_feed', JSON.stringify(feed));
      return json({ ok: true });
    }

    // GET /api/clients
    if (url.pathname === '/api/clients' && request.method === 'GET') {
      const raw = await env.KORSMOTION_DATA.get('clients');
      const clients = raw ? JSON.parse(raw) : [];
      return json({ clients: Array.isArray(clients) ? clients : [] });
    }

    // POST /api/clients — admin save
    if (url.pathname === '/api/clients' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }
      if (body.password !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);
      const clients = Array.isArray(body.clients) ? body.clients : [];
      await env.KORSMOTION_DATA.put('clients', JSON.stringify(clients));
      return json({ ok: true });
    }

    // POST /api/calculator — admin save
    if (url.pathname === '/api/calculator' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }
      if (body.password !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);
      const calc = normalizeCalculator(body.calculator || body);
      await env.KORSMOTION_DATA.put('calculator_data', JSON.stringify(calc));
      return json({ ok: true });
    }

    // POST /api/calculator-request — public lead form
    if (url.pathname === '/api/calculator-request' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }
      const name = (body.name || '').trim();
      const email = (body.email || '').trim();
      const phone = (body.phone || '').trim();
      const lang = (body.lang || 'ru').toLowerCase();
      const selectedOptions = Array.isArray(body.selectedOptions) ? body.selectedOptions : [];
      const totalInternal = parseInt(body.totalInternal, 10) || 0;
      if (!name || !email) return json({ error: 'Name and email required' }, 400);

      const optionsList = selectedOptions.length
        ? selectedOptions.map(o => `- ${o}`).join('\n')
        : '—';
      const adminMessage = [
        `Новый лид: ${name} (${email}, ${phone || '—'})`,
        `Язык: ${lang}`,
        'Выбрано:',
        optionsList,
        `Внутренняя расчетная стоимость: ${totalInternal} CHF`,
      ].join('\n');

      try {
        const fsRes = await fetch(`https://formspree.io/f/${FORMSPREE_CALCULATOR_ID}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            _subject: `Новый лид: ${name}`,
            _replyto: email,
            message: adminMessage,
            name,
            email,
            phone,
            lang,
            selectedOptions: optionsList,
            totalInternal,
          }),
        });
        if (!fsRes.ok) throw new Error('Formspree error');
      } catch (e) {
        return json({ error: 'Failed to send request' }, 500);
      }

      return json({
        ok: true,
        message: CALC_SUCCESS_MSG[lang] || CALC_SUCCESS_MSG.en,
      });
    }

    // POST /api/upload — save binary media to KV with MIME metadata
    if (url.pathname === '/api/upload' && request.method === 'POST') {
      const ct = request.headers.get('Content-Type') || '';
      let password;
      let path;
      let mime;
      let dataB64;

      try {
        if (ct.includes('application/json')) {
          const body = await request.json();
          password = body.password;
          path = body.path;
          mime = body.mime || body.contentType;
          dataB64 = body.data || body.base64;
        } else if (ct.includes('multipart/form-data')) {
          const form = await request.formData();
          password = form.get('password');
          path = form.get('path');
          const file = form.get('file');
          if (file && typeof file === 'object' && 'arrayBuffer' in file) {
            mime = file.type || mimeFromPath(path || file.name || '');
            if (!path) path = file.name;
            const buf = await file.arrayBuffer();
            const bytes = new Uint8Array(buf);
            let binary = '';
            for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
            dataB64 = btoa(binary);
          }
        } else {
          return json({ error: 'Unsupported Content-Type' }, 415);
        }
      } catch {
        return json({ error: 'Invalid upload payload' }, 400);
      }

      if (password !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);
      if (!path || !dataB64) return json({ error: 'path and data required' }, 400);

      const saved = await putKvFile(env, path, mime, dataB64);
      return json({ ok: true, ...saved });
    }

    // POST /api/hero — admin save
    if (url.pathname === '/api/hero' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: 'Invalid JSON' }, 400);
      }
      if (body.password !== ADMIN_PASSWORD) return json({ error: 'Unauthorized' }, 401);
      const hero = normalizeHero(body.hero || body);
      await env.KORSMOTION_DATA.put('hero_data', JSON.stringify(hero));
      return json({ ok: true });
    }

    // ── Lager 4.OG API ──────────────────────────────────────────────────────
    if (url.pathname === '/api/lager/parts' && request.method === 'GET') {
      const parts = (await getLagerParts(env)).map(p => normalizeLagerPart(p));
      return json({ parts });
    }

    if (url.pathname === '/api/lager/parts' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const parts = await getLagerParts(env);
      const part = normalizeLagerPart(body.part || body);
      if (!part.name || !part.location || !part.category) {
        return json({ error: 'name, location and category required' }, 400);
      }
      part.id = nextLagerId(parts);
      if (!part.keywords.length) {
        part.keywords = [part.name.toLowerCase(), part.category.toLowerCase()];
      }
      parts.push(part);
      await putLagerParts(env, parts);
      return json({ ok: true, part });
    }

    const lagerPartMatch = url.pathname.match(/^\/api\/lager\/parts\/(\d+)$/);
    if (lagerPartMatch && request.method === 'PUT') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const partId = parseInt(lagerPartMatch[1], 10);
      const parts = await getLagerParts(env);
      const idx = parts.findIndex(p => parseInt(p.id, 10) === partId);
      if (idx < 0) return json({ error: 'Not found' }, 404);
      const updated = normalizeLagerPart({ ...parts[idx], ...(body.part || body), id: partId }, partId);
      if (!updated.name || !updated.location || !updated.category) {
        return json({ error: 'name, location and category required' }, 400);
      }
      parts[idx] = updated;
      await putLagerParts(env, parts);
      return json({ ok: true, part: updated });
    }

    if (lagerPartMatch && request.method === 'DELETE') {
      let body = {};
      try {
        if (request.headers.get('Content-Type')?.includes('json')) body = await request.json();
      } catch { /* empty */ }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const partId = parseInt(lagerPartMatch[1], 10);
      const parts = await getLagerParts(env);
      const next = parts.filter(p => parseInt(p.id, 10) !== partId);
      if (next.length === parts.length) return json({ error: 'Not found' }, 404);
      await putLagerParts(env, next);
      return json({ ok: true });
    }

    if (url.pathname === '/api/lager/employees' && request.method === 'GET') {
      const employees = await getLagerEmployees(env);
      return json({ employees });
    }

    if (url.pathname === '/api/lager/employees' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const employees = await getLagerEmployees(env);
      const emp = normalizeLagerEmployee(body.employee || body);
      if (!emp.badge4 || emp.badge4.length !== 4 || !emp.name) {
        return json({ error: 'badge4 (4 digits) and name required' }, 400);
      }
      if (employees.some(e => e.badge4 === emp.badge4 && parseInt(e.id, 10) !== emp.id)) {
        return json({ error: 'Badge already exists' }, 409);
      }
      if (emp.id) {
        const idx = employees.findIndex(e => parseInt(e.id, 10) === emp.id);
        if (idx < 0) return json({ error: 'Not found' }, 404);
        employees[idx] = emp;
      } else {
        emp.id = nextLagerId(employees);
        employees.push(emp);
      }
      await putLagerEmployees(env, employees);
      return json({ ok: true, employee: emp });
    }

    const lagerEmpMatch = url.pathname.match(/^\/api\/lager\/employees\/(\d+)$/);
    if (lagerEmpMatch && request.method === 'DELETE') {
      let body = {};
      try {
        if (request.headers.get('Content-Type')?.includes('json')) body = await request.json();
      } catch { /* empty */ }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const empId = parseInt(lagerEmpMatch[1], 10);
      const employees = await getLagerEmployees(env);
      const next = employees.filter(e => parseInt(e.id, 10) !== empId);
      if (next.length === employees.length) return json({ error: 'Not found' }, 404);
      await putLagerEmployees(env, next);
      return json({ ok: true });
    }

    if (url.pathname === '/api/lager/log' && request.method === 'GET') {
      const isAdmin = request.headers.get('X-Admin-Password') === ADMIN_PASSWORD;
      const log = await getLagerLog(env);
      if (isAdmin) return json({ log });
      return json({ log: log.slice(0, 50) });
    }

    if (url.pathname === '/api/lager/categories' && request.method === 'GET') {
      const categories = await getLagerCategories(env);
      return json({ categories });
    }

    if (url.pathname === '/api/lager/categories' && request.method === 'PUT') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const categories = normalizeLagerStringList(body.categories, LAGER_DEFAULT_CATEGORIES);
      if (!categories.length) return json({ error: 'At least one category required' }, 400);
      await putLagerCategories(env, categories);
      return json({ ok: true, categories });
    }

    if (url.pathname === '/api/lager/machines' && request.method === 'GET') {
      const machines = await getLagerMachines(env);
      return json({ machines });
    }

    if (url.pathname === '/api/lager/machines' && request.method === 'PUT') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!isAdminRequest(request, body)) return json({ error: 'Unauthorized' }, 401);
      const machines = normalizeLagerStringList(body.machines, LAGER_DEFAULT_MACHINES);
      if (!machines.length) return json({ error: 'At least one machine required' }, 400);
      await putLagerMachines(env, machines);
      return json({ ok: true, machines });
    }

    if (url.pathname === '/api/lager/withdraw' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      const partId = parseInt(body.partId, 10);
      const qty = Math.max(1, parseInt(body.qty, 10) || 1);
      const badge4 = String(body.badge4 || '').trim().replace(/\D/g, '').slice(0, 4);
      const machine = String(body.machine || 'Sonstiges').trim() || 'Sonstiges';
      if (!partId || badge4.length !== 4) {
        return json({ error: 'partId and badge4 required' }, 400);
      }
      const employees = await getLagerEmployees(env);
      const emp = employees.find(e => e.badge4 === badge4);
      if (!emp) return json({ error: 'Unknown badge', code: 'BADGE_UNKNOWN' }, 404);
      const parts = await getLagerParts(env);
      const idx = parts.findIndex(p => parseInt(p.id, 10) === partId);
      if (idx < 0) return json({ error: 'Part not found' }, 404);
      const part = parts[idx];
      if (part.bestand < qty) {
        return json({ error: 'Insufficient stock', bestand: part.bestand }, 400);
      }
      const bestandBefore = part.bestand;
      part.bestand -= qty;
      const bestandAfter = part.bestand;
      parts[idx] = part;
      await putLagerParts(env, parts);
      const log = await getLagerLog(env);
      const entry = {
        id: 'log_' + Date.now().toString(36),
        datetime: new Date().toISOString(),
        employeeId: emp.id,
        employeeName: emp.name,
        partId: part.id,
        partName: part.name,
        dynawinNr: part.nr,
        qty,
        machine,
        bestandBefore,
        bestandAfter,
      };
      log.unshift(entry);
      await putLagerLog(env, log);
      return json({ ok: true, entry, part: normalizeLagerPart(part, part.id) });
    }

    if (url.pathname === '/api/lager/photo-upload' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      const sessionId = String(body.sessionId || '').trim();
      const imageBase64 = String(body.imageBase64 || '').trim();
      const slot = parseInt(body.slot, 10);
      if (!isValidLagerSessionId(sessionId)) return json({ error: 'Invalid session' }, 400);
      if (!imageBase64 || imageBase64.length > 2_500_000) {
        return json({ error: 'imageBase64 required' }, 400);
      }
      if (!Number.isInteger(slot) || slot < 1 || slot > 3) {
        return json({ error: 'slot must be 1, 2, or 3' }, 400);
      }
      const payload = JSON.stringify({
        imageBase64,
        slot,
        timestamp: new Date().toISOString(),
      });
      await env.KORSMOTION_DATA.put(lagerPhotoKey(sessionId, slot), payload, { expirationTtl: LAGER_PHOTO_TTL });
      return json({ ok: true, slot });
    }

    if (url.pathname === '/api/lager/photo-poll' && request.method === 'GET') {
      const sessionId = String(url.searchParams.get('session') || '').trim();
      if (!isValidLagerSessionId(sessionId)) return json({ error: 'Invalid session' }, 400);
      const slots = {};
      for (let slot = 1; slot <= 3; slot++) {
        const key = lagerPhotoKey(sessionId, slot);
        const raw = await env.KORSMOTION_DATA.get(key);
        if (!raw) {
          slots[String(slot)] = { ready: false };
          continue;
        }
        try {
          const data = JSON.parse(raw);
          slots[String(slot)] = { ready: true, imageBase64: data.imageBase64 || '' };
          await env.KORSMOTION_DATA.delete(key);
        } catch {
          slots[String(slot)] = { ready: false };
        }
      }
      const anyReady = Object.values(slots).some(s => s.ready);
      return json({ slots, anyReady });
    }

    // Everything else — KV media first, then static assets from Pages
    return serveAssetOrKv(request, env);
  },
};
