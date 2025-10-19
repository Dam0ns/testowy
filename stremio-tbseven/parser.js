const cheerio = require('cheerio');

function parseLibrary(html) {
  const $ = cheerio.load(html);
  const results = [];
  $('table.list tbody tr').each((i, tr) => {
    const tds = $(tr).find('td');
    if (tds.length < 2) return;
    const a = $(tds[1]).find('a');
    const href = a.attr('href');
    let filename = a.text().trim();
    if (!filename) filename = href || 'unknown';
    const expire = $(tds[3]).text().trim();
    const size = $(tds[2]).text().trim();
    results.push({ href, filename, expire, size });
  });
  return results;
}

function parseSearchResults(html) {
  const $ = cheerio.load(html);
  const rows = [];
  const yearRegex = /\b(19\d{2}|20\d{2})\b/;
  // accept leading zeros in season/episode (S01E02, S1E02, S01e02, etc.)
  const episodeRegex = /s0*(\d{1,2})[._ -]?e0*(\d{1,3})/i;
  const episodeRegex2 = /(\d{1,2})x0*(\d{1,3})/i;

  $('tr').each((i, tr) => {
    // try to extract label, input value, size, host
    const label = $(tr).find('label').first().text().trim();
    const input = $(tr).find('input').first().attr('value');
    const tds = $(tr).find('td');
    const size = tds.eq(3).text().trim();
    const host = tds.eq(1).text().trim();
    if (label && input) {
      const yearMatch = label.match(yearRegex);
      const year = yearMatch ? parseInt(yearMatch[0], 10) : null;

      let season = null;
      let episode = null;
      const episodeMatch = label.match(episodeRegex);
      if (episodeMatch) {
        season = parseInt(episodeMatch[1], 10);
        episode = parseInt(episodeMatch[2], 10);
      } else {
        const m2 = label.match(episodeRegex2);
        if (m2) {
          season = parseInt(m2[1], 10);
          episode = parseInt(m2[2], 10);
        }
      }

      rows.push({ label, input, size, host, year, season, episode });
    }
  });
  return rows;
}

function parseDownloadDiv(html) {
  const $ = cheerio.load(html);

  // Primary: div.download -> take second anchor href and size
  const divs = $('div.download');
  if (divs.length) {
    for (let i = 0; i < divs.length; i++) {
      const div = divs.eq(i);
      const anchors = div.find('a');
      if (anchors.length >= 1) {
        // FanFilm expects second anchor; but some variants use first
        const idx = Math.min(1, anchors.length - 1);
        const href = anchors.eq(idx).attr('href');
        const text = div.text().trim();
        const size = text.split('|').pop().trim();
        if (href) return { href, size, method: 'download_div' };
      }
    }
  }

  // Fallback: meta refresh
  const meta = $('meta[http-equiv="refresh"]').attr('content');
  if (meta) {
    const m = meta.match(/url=(.*)/i);
    if (m) return { href: m[1].trim(), size: null, method: 'meta_refresh' };
  }

  // Fallback: script location or window.location
  const scripts = $('script').get();
  for (let i = 0; i < scripts.length; i++) {
    const s = $(scripts[i]).html() || '';
    const m = s.match(/location\.href\s*=\s*['"]([^'"]+)['"]/i) || s.match(/window\.location\s*=\s*['"]([^'"]+)['"]/i);
    if (m) return { href: m[1].trim(), size: null, method: 'script_redirect' };
  }

  // Generic fallback: prefer anchors pointing outside tb7 domain
  const anchors = $('a[href]').map((i, a) => $(a).attr('href')).get();
  for (const a of anchors) {
    if (!a) continue;
    if (!a.includes('tb7.pl') && !a.startsWith('#')) return { href: a, size: null, method: 'anchor_fallback' };
  }

  return null;
}

module.exports = { parseLibrary, parseSearchResults, parseDownloadDiv };
