const express = require('express');
const fetch = require('node-fetch');
const TB7Client = require('./tb7-client');
const parser = require('./parser');

const app = express();
const PORT = process.env.PORT || 7000;
const MAX_SIZE_GB = parseFloat(process.env.MAX_SIZE_GB || '15');

const manifest = {
  id: 'org.tb7.stremio',
  version: '0.3.2', // Wersja zaktualizowana
  name: 'TB7 Link Chooser',
  description: 'Wybierz plik z listy, a następnie wygeneruj dla niego link premium z tb7.pl.',
  logo: 'https://i.imgur.com/t9HLm2S.png',
  types: ['movie', 'series'],
  resources: ['stream'],
  idPrefixes: ['tt'],
  catalogs: [],
  behaviorHints: {
    configurable: false,
    configurationRequired: true
  }
};

const fs = require('fs');
const path = require('path');

const CONFIG_FILE = path.join(__dirname, 'addon.config.json');

function loadConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const txt = fs.readFileSync(CONFIG_FILE, 'utf8');
      fileCfg = JSON.parse(txt || '{}');
    }
  } catch (e) {
    console.warn('[config] Failed to load config file', e && e.message);
    fileCfg = {};
  }

  // env overrides file
  const cfg = {
    tb7_username: process.env.TB7_USERNAME || fileCfg.tb7_username || null,
    tb7_password: process.env.TB7_PASSWORD || fileCfg.tb7_password || null,
    max_size_gb: parseFloat(process.env.MAX_SIZE_GB || fileCfg.max_size_gb || '15'),
    tb7_max_pages: parseInt(process.env.TB7_MAX_PAGES || fileCfg.tb7_max_pages || '10', 10),
  };
  return cfg;
}

const CONFIG = loadConfig();

const tb7 = new TB7Client();
// token-based configs
const TOKENS_FILE = path.join(__dirname, 'data', 'tokens.json');
const JARS_DIR = path.join(__dirname, 'data', 'jars');
const secure = require('./lib/secure');
const TOKEN_STORE_KEY = process.env.TOKEN_STORE_KEY || null;

function ensureDataDirs() {
  const d = path.join(__dirname, 'data');
  if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(JARS_DIR)) fs.mkdirSync(JARS_DIR, { recursive: true });
  if (!fs.existsSync(TOKENS_FILE)) fs.writeFileSync(TOKENS_FILE, JSON.stringify({}));
}
ensureDataDirs();

function loadTokens() {
  try {
    const raw = fs.readFileSync(TOKENS_FILE, 'utf8') || '';
    if (!raw) return {};
    if (TOKEN_STORE_KEY) {
      const dec = secure.decrypt(raw, TOKEN_STORE_KEY);
      return JSON.parse(dec || '{}');
    } else {
      // legacy/unencrypted fallback
      return JSON.parse(raw || '{}');
    }
  } catch (e) { console.warn('[tokens] Failed to load tokens', e && e.message); return {}; }
}

function saveTokens(obj) {
  try {
    if (TOKEN_STORE_KEY) {
      const enc = secure.encrypt(JSON.stringify(obj || {}), TOKEN_STORE_KEY);
      fs.writeFileSync(TOKENS_FILE, enc, { encoding: 'utf8' });
    } else {
      fs.writeFileSync(TOKENS_FILE, JSON.stringify(obj, null, 2), { encoding: 'utf8' });
    }
  } catch (e) {
    console.warn('[tokens] Failed to save tokens', e && e.message);
  }
}

function makeToken() {
  return Math.random().toString(36).slice(2, 10);
}

app.get('/configure', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`
    <html><body>
      <h3>Stremio TB7 configuration</h3>
      <form method="POST" action="/configure/save">
        TB7 login: <input name="login"><br>
        TB7 password: <input name="password" type="password"><br>
        <button type="submit">Save and generate token</button>
      </form>
    </body></html>
  `);
});

const bodyParser = require('body-parser');
app.use(bodyParser.urlencoded({ extended: true }));

app.post('/configure/save', (req, res) => {
  const { login, password } = req.body;
  if (!login || !password) return res.status(400).send('Missing');
  const tokens = loadTokens();
  const token = makeToken();
  tokens[token] = { login, password, created: Date.now() };
  saveTokens(tokens);
  // return a URL that can be pasted into Stremio (example usage)
  const url = `stremio://addon-config?addon=org.tb7.stremio&token=${token}`;
  res.send(`Saved. Use this token URL in Stremio: <pre>${url}</pre>`);
});

// helper: build TB7Client for token
function tb7ClientForToken(token) {
  const tokens = loadTokens();
  const t = tokens[token];
  if (!t) return null;
  const jarFile = path.join(JARS_DIR, `${token}.json`);
  const client = new (require('./tb7-client'))({ jarFile });
  return { client, login: t.login, password: t.password };
}

// Helpers: normalize titles and parse season/episode from labels
function normalizeTitle(t) {
  if (!t) return '';
  try {
    t = t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  } catch (e) {}
  t = String(t).toLowerCase();
  t = t.replace(/[_.\-+]+/g, ' ');
  t = t.replace(/[^a-z0-9 ]+/g, ' ');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return t;
}

function titleMatches(searchTitle, filename) {
  const s = normalizeTitle(searchTitle);
  const f = normalizeTitle(filename);
  if (!s || !f) return false;
  const words = s.split(' ').filter(w => w && w.length > 2); // ignore very short words
  if (words.length === 0) return false;
  let count = 0;
  for (const w of words) if (f.includes(w)) count++;
  const ratio = count / words.length;
  const minMatches = Math.max(2, Math.ceil(words.length * 0.6));
  return count >= minMatches && ratio >= 0.6;
}

function parseSeasonEpisodeFromLabel(label) {
  if (!label) return { season: null, episode: null };
  // accept leading zeros: S01E02, 1x02, S1 E02 etc.
  const re = /s(?:eason)?[ ._\-]?0*(\d{1,2})[ ._\-]?(?:e|ep)?[ ._\-]?0*(\d{1,3})/i;
  const re2 = /(\d{1,2})x0*(\d{1,3})/i;
  let m = label.match(re);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  m = label.match(re2);
  if (m) return { season: parseInt(m[1], 10), episode: parseInt(m[2], 10) };
  return { season: null, episode: null };
}

function isLikelyEpisode(label) {
  if (!label) return false;
  const l = String(label);
  // Common episode markers: S01E02, 1x02, S1 E02, season 1, sezon 1, odc. 02, ep02
  const patterns = [
    /\bS0*\d{1,2}E0*\d{1,3}\b/i,
    /\b\d{1,2}x0*\d{1,3}\b/i,
    /\bseason\b/i,
    /\bsezon\b/i,
    /\bodc\b/i,
    /\b(ep|ep\.|episode)\b/i,
    /\bseries\b/i
  ];
  return patterns.some(re => re.test(l));
}

// Allowed video file extensions (lowercase, without dot)
const VIDEO_EXTENSIONS = new Set(['avi','mkv','mp4','mpg','mov','ts','mts','2ts','webm','flv','wmv','iso','vob','mpg','m4v']);

app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  next();
});

async function ensureLogin() {
  const user = CONFIG.tb7_username;
  const pass = CONFIG.tb7_password;
  if (!user || !pass) throw new Error('TB7 credentials not set in config or env (TB7_USERNAME/TB7_PASSWORD)');
  return tb7.ensureLogin(user, pass);
}

app.get('/manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(manifest);
});

const TMDB_API_KEY = process.env.TMDB_API_KEY || '5998f860b5460507d1ee9ac7f8f71cd1';
const TB7_MAX_PAGES = parseInt(process.env.TB7_MAX_PAGES || '10', 10);

const BANNED_KEYWORDS = ['onlyfans','only fan','xxx','porn','erotic','erotyka','18+','xvideo','xvideos','pornhub','camgirl','camgirls','cams','cam','sex','adult','nudes','nude'];

function containsBannedKeyword(label) {
  if (!label) return false;
  const l = String(label).toLowerCase();
  return BANNED_KEYWORDS.some(k => l.includes(k));
}

function parseSizeToGB(sizeStr) {
  if (!sizeStr) return 0;
  const m = String(sizeStr).match(/([\d\.\,]+)\s*(GB|MB|KB)/i);
  if (!m) return 0;
  let v = parseFloat(m[1].replace(',', '.'));
  const unit = (m[2] || '').toUpperCase();
  if (unit === 'GB') return v;
  if (unit === 'MB') return v / 1024;
  if (unit === 'KB') return v / 1024 / 1024;
  return 0;
}
































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































































async function getTmdbMeta(type, imdbId) {
  console.log(`[tmdb] Fetching TMDB ID for ${imdbId}`);
  const findResponse = await fetch(`https://api.themoviedb.org/3/find/${imdbId}?api_key=${TMDB_API_KEY}&external_source=imdb_id`);
  const findData = await findResponse.json();
  // TMDB find may return results in movie_results and tv_results.
  const movieResults = findData.movie_results || [];
  const tvResults = findData.tv_results || [];

  if ((!movieResults || movieResults.length === 0) && (!tvResults || tvResults.length === 0)) {
    console.warn('[tmdb] TMDB /find returned no results for', imdbId, 'full response:', JSON.stringify(findData));
    return null; // let caller decide how to fallback (we are TMDB-only)
  }

  let chosen = null;
  let chosenKind = null; // 'movie' or 'tv'
  if (type === 'series') {
    if (tvResults.length) {
      chosen = tvResults[0];
      chosenKind = 'tv';
    } else if (movieResults.length) {
      chosen = movieResults[0];
      chosenKind = 'movie';
    }
  } else {
    if (movieResults.length) {
      chosen = movieResults[0];
      chosenKind = 'movie';
    } else if (tvResults.length) {
      chosen = tvResults[0];
      chosenKind = 'tv';
    }
  }

  const tmdbId = chosen.id;
  console.log(`[tmdb] Found TMDB ID: ${tmdbId} (kind=${chosenKind})`);

  const detailsEndpoint = chosenKind === 'tv' ? 'tv' : 'movie';
  const detailsResponse = await fetch(`https://api.themoviedb.org/3/${detailsEndpoint}/${tmdbId}?api_key=${TMDB_API_KEY}&language=pl-PL`);
  const detailsData = await detailsResponse.json();

  const polishTitle = detailsData.title || detailsData.name;
  const year = new Date(detailsData.release_date || detailsData.first_air_date).getFullYear();

  console.log(`[tmdb] Found Polish Title: "${polishTitle}", Year: ${year}`);
  
  return { polishTitle, year };
}

// Try TMDB search by a human-friendly name (used as fallback when /find by IMDb ID yields nothing)
async function searchTmdbByName(name, type) {
  if (!name) return null;
  console.log(`[tmdb] Searching TMDB by name: "${name}" (type=${type})`);
  const q = encodeURIComponent(name);
  // Prefer tv search for series first
  if (type === 'series') {
    const tvResp = await fetch(`https://api.themoviedb.org/3/search/tv?api_key=${TMDB_API_KEY}&language=pl-PL&query=${q}`);
    const tvData = await tvResp.json();
    if (tvData && tvData.results && tvData.results.length) {
      const first = tvData.results[0];
      const details = await fetch(`https://api.themoviedb.org/3/tv/${first.id}?api_key=${TMDB_API_KEY}&language=pl-PL`);
      const d = await details.json();
      return { polishTitle: d.name || d.title, year: new Date(d.first_air_date).getFullYear() };
    }
    // fallback to movie search
    const movieResp = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${TMDB_API_KEY}&language=pl-PL&query=${q}`);
    const movieData = await movieResp.json();
    if (movieData && movieData.results && movieData.results.length) {
      const first = movieData.results[0];
      const details = await fetch(`https://api.themoviedb.org/3/movie/${first.id}?api_key=${TMDB_API_KEY}&language=pl-PL`);
      const d = await details.json();
      return { polishTitle: d.title || d.name, year: new Date(d.release_date || d.first_air_date).getFullYear() };
    }
  } else {
    // movie: prefer movie search
    const movieResp = await fetch(`https://api.themoviedb.org/3/search/movie?api_key=${TMDB_API_KEY}&language=pl-PL&query=${q}`);
    const movieData = await movieResp.json();
    if (movieData && movieData.results && movieData.results.length) {
      const first = movieData.results[0];
      const details = await fetch(`https://api.themoviedb.org/3/movie/${first.id}?api_key=${TMDB_API_KEY}&language=pl-PL`);
      const d = await details.json();
      return { polishTitle: d.title || d.name, year: new Date(d.release_date || d.first_air_date).getFullYear() };
    }
    // fallback to tv search
    const tvResp = await fetch(`https://api.themoviedb.org/3/search/tv?api_key=${TMDB_API_KEY}&language=pl-PL&query=${q}`);
    const tvData = await tvResp.json();
    if (tvData && tvData.results && tvData.results.length) {
      const first = tvData.results[0];
      const details = await fetch(`https://api.themoviedb.org/3/tv/${first.id}?api_key=${TMDB_API_KEY}&language=pl-PL`);
      const d = await details.json();
      return { polishTitle: d.name || d.title, year: new Date(d.first_air_date).getFullYear() };
    }
  }
  return null;
}

function extractTitleFromLabel(label) {
  if (!label) return null;
  // Remove common tags: resolution, codecs, group, year, size, season/episode markers, file ext
  let t = label;
  // remove extension
  t = t.replace(/\.[a-z0-9]{2,6}(?:\s|$)/i, ' ');
  // remove size markers like 1.4 GB or 700MB
  t = t.replace(/\b\d+(?:[\.,]\d+)?\s*(GB|MB|KB)\b/ig, ' ');
  // remove years (4-digit between 1900-2099)
  t = t.replace(/\b(19|20)\d{2}\b/g, ' ');
  // remove resolution and codec tags
  t = t.replace(/\b(720p|1080p|2160p|x264|x265|h264|h265|HEVC|WEBRip|HDTV|BluRay|BRRip)\b/ig, ' ');
  // remove season/episode like S01E02, 1x02
  t = t.replace(/\bS?\d{1,2}[xEe]\d{1,3}\b/g, ' ');
  // remove group tags in brackets
  t = t.replace(/\[[^\]]+\]|\([^\)]+\)/g, ' ');
  // replace separators with spaces and collapse
  t = t.replace(/[._\-\+\/]+/g, ' ');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return t || null;
}


app.get('/stream/:type/:id', async (req, res) => {
  const { type } = req.params;
  const [imdbId, seasonStr, episodeStr] = req.params.id.replace('.json', '').split(':');

  console.log(`[index] Stream request for options: type=${type}, id=${imdbId}`);

  try {
    // detect token from query or header (manifest registered with ?token=...)
    const token = req.query && req.query.token ? req.query.token : (req.headers['x-stremio-token'] || null);
    let client = null;
    let clientLogin = null;
    let clientPass = null;
    if (token) {
      const tinfo = tb7ClientForToken(token);
      if (!tinfo) {
        console.warn('[index] Invalid token provided:', token);
        return res.status(400).send({ streams: [] });
      }
      client = tinfo.client;
      clientLogin = tinfo.login;
      clientPass = tinfo.password;
      console.log('[index] Using token-based TB7 client for token', token);
      await client.ensureLogin(clientLogin, clientPass);
    } else {
      // fallback to global client using CONFIG credentials
      await ensureLogin();
      client = tb7;
    }

    if (imdbId.startsWith('tt')) {
      let polishTitle = null;
      let year = null;
      const meta = await getTmdbMeta(type, imdbId);
      if (meta) {
        polishTitle = meta.polishTitle;
        year = meta.year;
      } else {
        console.warn('[index] TMDB lookup returned no data; falling back to IMDB id as search query (TMDB-only mode)');
      }

  const searchQueryBase = polishTitle || imdbId;
      const season = seasonStr ? parseInt(seasonStr, 10) : null;
      const episode = episodeStr ? parseInt(episodeStr, 10) : null;

      // For series, add season to search query for better results
      const searchQuery = (type === 'series' && season)
        ? `${polishTitle || searchQueryBase} s${String(season).padStart(2, '0')}`
        : searchQueryBase;

      console.log(`[index] Searching TB7 for: "${searchQuery}"`);

      // First, run TB7 search to collect candidates (aggregate multiple pages)
      // Only fetch the first page (fixed by request)
      let allResults = [];
      try {
        const firstHtml = await client.search(searchQuery, 1);
        const firstPageResults = parser.parseSearchResults(firstHtml) || [];
        console.log(`[index] TB7 page 1 returned ${firstPageResults.length} results`);
        allResults = firstPageResults;
      } catch (e) {
        console.warn('[index] Error fetching TB7 first page', e && e.message);
      }

      // dedupe by input field
      const seen = new Set();
      const deduped = [];
      for (const r of allResults) {
        if (!r || !r.input) continue;
        if (seen.has(r.input)) continue;
        seen.add(r.input);
        deduped.push(r);
      }

      // filter banned keywords early and compute size in GB
      const preFiltered = deduped.map(r => ({ ...r, sizeGB: parseSizeToGB(r.size) }))
                                 .filter(r => !containsBannedKeyword(r.label));

      // sort by size descending (largest first)
      preFiltered.sort((a, b) => (b.sizeGB || 0) - (a.sizeGB || 0));

      const searchResults = preFiltered;
      console.log(`[index] Aggregated ${allResults.length} total, deduped ${deduped.length}, after banned-filter ${searchResults.length} for "${searchQuery}"`);

      // If TMDB lookup by imdbId failed, attempt to infer a likely title from TB7 labels and call TMDB search by name
      if (!polishTitle) {
        console.log('[index] TMDB lookup returned null — attempting name-based TMDB search using TB7 labels');
        for (const r of searchResults) {
          const candidate = extractTitleFromLabel(r.label);
          if (!candidate) continue;
          const metaByName = await searchTmdbByName(candidate, type).catch(e => { console.warn('[tmdb] search by name failed', e && e.message); return null; });
          if (metaByName) {
            polishTitle = metaByName.polishTitle;
            year = metaByName.year;
            console.log('[index] TMDB name search succeeded with candidate:', candidate, '->', polishTitle, year);
            break;
          }
        }
      }

      const filteredResults = searchResults.filter(result => {
        if (type === 'movie') {
          // skip obvious TV episode files when searching for movies
          if (isLikelyEpisode(result.label)) return false;
          // Prefer year match when available
          if (result.year) {
            if (result.year === year) return true;
            if (result.year === year - 1) return true;
            return false;
          }
          // If no year, fallback to title matching (require reasonable match)
          return titleMatches(polishTitle, result.label);
        } else if (type === 'series') {
          // Try explicit season/episode parsed by parser first
          if (result.season != null && result.episode != null) {
            return result.season === season && result.episode === episode;
          }
          // Fallback: try to parse season/episode from filename
          const se = parseSeasonEpisodeFromLabel(result.label);
          if (se.season != null && se.episode != null) {
            return se.season === season && se.episode === episode;
          }
          // Last resort: check title similarity
          return titleMatches(polishTitle, result.label);
        }
        return false;
      });

      if (type === 'series') {
        console.log(`[index] Filtered results by S${season}E${episode}. Kept ${filteredResults.length} of ${searchResults.length}.`);
      } else {
        console.log(`[index] Filtered ${searchResults.length - filteredResults.length} results by year. Kept ${filteredResults.length}.`);
      }

      const streams = filteredResults
        .map(result => {
            const sizeMatch = result.size.match(/([\d\.]+)\s*(GB|MB|KB)/i);
            let sizeInGB = 0;
            if (sizeMatch) {
                const size = parseFloat(sizeMatch[1]);
                const unit = sizeMatch[2].toUpperCase();
                if (unit === 'GB') sizeInGB = size;
                else if (unit === 'MB') sizeInGB = size / 1024;
                else if (unit === 'KB') sizeInGB = size / 1024 / 1024;
            }

      if (sizeInGB <= MAX_SIZE_GB) {
        // filter by extension
        const fname = result.label || '';
        const extMatch = fname.match(/\.([^.\s]{2,6})$/);
        const ext = extMatch ? extMatch[1].toLowerCase() : '';
        if (ext && !VIDEO_EXTENSIONS.has(ext)) {
          console.log(`[index] Skipping non-video extension .${ext}: ${fname}`);
          return null;
        }
        return {
          name: `TB7 [${result.size}]`,
          description: result.label,
          url: `http://127.0.0.1:${PORT}/resolve/tb7:${encodeURIComponent(result.input)}${token ? `?token=${encodeURIComponent(token)}` : ''}`
        };
            } else {
                console.log(`[index] Skipping result due to size limit (> ${MAX_SIZE_GB}GB): ${result.label}`);
                return null;
            }
        })
        .filter(Boolean);

      console.log(`[index] Returning ${streams.length} options to Stremio.`);
      return res.send({ streams });
    }
  } catch (error) {
    console.error(`[index] Error processing request for ${imdbId}:`, error);
  }

  return res.send({ streams: [] });
});

app.get('/resolve/:id', async (req, res) => {
    const { id } = req.params;
    console.log(`[resolver] Received request to resolve id: ${id}`);

    if (!id.startsWith('tb7:')) {
        return res.status(400).send('Invalid ID format');
    }

    try {
        // detect token per request
        const token = req.query && req.query.token ? req.query.token : (req.headers['x-stremio-token'] || null);
        let client = null;
        let clientLogin = null;
        let clientPass = null;
        if (token) {
          const tinfo = tb7ClientForToken(token);
          if (!tinfo) {
            console.warn('[resolver] Invalid token provided:', token);
            return res.status(400).send('Invalid token');
          }
          client = tinfo.client;
          clientLogin = tinfo.login;
          clientPass = tinfo.password;
          await client.ensureLogin(clientLogin, clientPass);
        } else {
          await ensureLogin();
          client = tb7;
        }

        const intermediateLink = decodeURIComponent(id.replace('tb7:', ''));
        console.log(`[resolver] Generating premium link for: ${intermediateLink}`);

        const finalUrl = await client.getStreamUrl(intermediateLink);
        console.log(`[resolver] Generated final URL for redirect. Player will be sent to: ${finalUrl}`);

        res.redirect(302, finalUrl);

    } catch (error) {
        console.error(`[resolver] Failed to resolve link for id ${id}:`, error);
        res.status(500).send('Failed to resolve premium link');
    }
});

app.listen(PORT, () => {
  console.log(`stremio-tb7 listening on http://localhost:${PORT}`);
  console.log(`Using MAX_SIZE_GB limit: ${MAX_SIZE_GB} GB`);
});