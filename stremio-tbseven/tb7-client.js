const fetch = require('node-fetch');
const tough = require('tough-cookie');
const fetchCookie = require('fetch-cookie');
const { URLSearchParams } = require('url');
const https = require('https');

const CookieJar = tough.CookieJar;
const fs = require('fs');
const path = require('path');

class TB7Client {
  constructor({ baseUrl = 'https://tb7.pl', jarFile = null } = {}) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.jarFile = path.resolve(jarFile || process.env.COOKIES_FILE || './data/cookiejar.json');

    try {
      if (fs.existsSync(this.jarFile)) {
        const serializedJar = fs.readFileSync(this.jarFile, 'utf8');
        this.jar = tough.CookieJar.deserializeSync(JSON.parse(serializedJar));
      } else {
        this.jar = new CookieJar();
      }
    } catch (err) {
      console.warn('[tb7-client] Could not load cookie jar, starting fresh.', err.message);
      this.jar = new CookieJar();
    }

    if (process.env.TB7_COOKIE) {
      try {
        this.setCookiesFromString(process.env.TB7_COOKIE);
        console.log('[tb7-client] using TB7_COOKIE from env, injected into jar');
        this._saveJar();
      } catch (e) {
        console.warn('[tb7-client] failed to inject TB7_COOKIE', e && e.message);
      }
    }

    try {
      if (typeof fetchCookie === 'function') {
        this.fetch = fetchCookie(fetch, this.jar);
      } else if (fetchCookie && typeof fetchCookie.default === 'function') {
        this.fetch = fetchCookie.default(fetch, this.jar);
      } else {
        console.error('[tb7-client] Could not initialize fetch-cookie. Cookie support will be disabled.');
        this.fetch = fetch;
      }
    } catch (err) {
      console.error('[tb7-client] Error initializing fetch-cookie:', err);
      this.fetch = fetch;
    }

    this.headers = {
      'Connection': 'keep-alive',
      'Upgrade-Insecure-Requests': '1',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
      'DNT': '1',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,image/apng,*/*;q=0.8',
      'Accept-Language': 'pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7',
    };
  }

  _saveJar() {
    try {
      const dir = path.dirname(this.jarFile);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const serializedJar = this.jar.serializeSync();
      fs.writeFileSync(this.jarFile, JSON.stringify(serializedJar));
    } catch (err) {
      console.error('Failed to save cookie jar', err.message);
    }
  }

  setCookiesFromString(cookieStr) {
    const parts = cookieStr.split(/;\s*/);
    for (const p of parts) {
      const [name, ...rest] = p.split('=');
      if (!name) continue;
      const value = rest.join('=');
      try {
        const cookie = new tough.Cookie({ key: name.trim(), value: value.trim(), httpOnly: false, path: '/' });
        this.jar.setCookieSync(cookie.toString(), this.baseUrl + '/');
      } catch (e) {
        try { this.jar.setCookieSync(`${name.trim()}=${value.trim()}`, this.baseUrl + '/'); } catch (err) { }
      }
    }
  }

  getCookiesString() {
    try {
      const cookies = this.jar.getCookiesSync(this.baseUrl + '/');
      return cookies.map(c => `${c.key}=${c.value}`).join('; ');
    } catch (e) {
      return '';
    }
  }

  async login(username, password) {
    if (!username || !password) throw new Error('missing credentials');
    const loginUrl = `${this.baseUrl}/login`;

    const body = new URLSearchParams();
    body.append('login', username);
    body.append('password', password);

    const postHeaders = { ...this.headers, 'Content-Type': 'application/x-www-form-urlencoded' };
    const agent = new https.Agent({ rejectUnauthorized: false });

    await this.fetch(loginUrl, {
      method: 'POST',
      headers: postHeaders,
      body: body.toString(),
      redirect: 'manual',
      agent,
    });

    const verifyResponse = await this.fetch(this.baseUrl, { headers: this.headers, agent });
    const text = await verifyResponse.text();

    const logged = text.includes(username);
    console.log(`[tb7-client] Login check for user '${username}': ${logged}`);

    if (!logged) {
      let errorMessage = 'Login failed. Check credentials or site status.';
      if (text.includes('Błędny login lub hasło')) {
        errorMessage = 'Invalid username or password.';
      } else if (text.includes('captcha')) {
        errorMessage = 'CAPTCHA is required. Manual login in a browser might be needed first.';
      }
      console.error(`[tb7-client] Login failure reason: ${errorMessage}`);
      throw new Error(errorMessage);
    }

    this._saveJar();
    return true;
  }

  async ensureLogin(username, password) {
    try {
      const agent = new https.Agent({ rejectUnauthorized: false });
      const response = await this.fetch(this.baseUrl, { headers: this.headers, agent });
      const text = await response.text();
      if (text.includes(username)) {
        console.log('[tb7-client] Session is still valid.');
        return true;
      }
    } catch (err) {
      console.error('[tb7-client] Failed to verify existing session, will try to log in.', err);
    }
    
    return this.login(username, password);
  }

  async search(query, page = 1) {
    const searchUrl = `${this.baseUrl}/mojekonto/szukaj/${page}`;
    const res = await this.fetch(searchUrl, {
      method: 'POST',
      headers: { ...this.headers, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ type: '1', search: query }).toString(),
      agent: new https.Agent({ rejectUnauthorized: false })
    });
    const text = await res.text();
    return text;
  }

  async postSciagaj(payload) {
    const url = `${this.baseUrl}/mojekonto/sciagaj`;
    const body = new URLSearchParams(payload);
    const agent = new https.Agent({ rejectUnauthorized: false });
    const headers = {
      ...this.headers,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Referer': `${this.baseUrl}/mojekonto/pliki`,
      'Origin': this.baseUrl,
      'X-Requested-With': 'XMLHttpRequest',
    };
    const res = await this.fetch(url, {
      method: 'POST',
      headers,
      body: body.toString(),
      redirect: 'follow',
      agent,
    });
    const text = await res.text();
    this._saveJar();
    return text;
  }

  async getStreamUrl(intermediateLink) {
    console.log(`[tb7-client] Activating link: ${intermediateLink}`);
    const step1Response = await this.postSciagaj({ step: '1', content: intermediateLink });

    if (!step1Response.includes('value="Wgraj linki"')) {
      console.error('[tb7-client] Step 1 failed. "Wgraj linki" button not found.');
      if (step1Response.includes('ymagane dodatkowe')) {
        throw new Error('Brak wystarczającego transferu. (Not enough transfer credit)');
      }
      throw new Error('Link nieaktywny lub wystąpił inny błąd. (Link inactive or other error)');
    }
    console.log('[tb7-client] Step 1 successful.');

    console.log('[tb7-client] Performing step 2 to generate premium link.');
    const step2Response = await this.postSciagaj({ '0': 'on', step: '2' });

    // Obsługa strony-pułapki, która odsyła do innych serwisów
    if (step2Response.includes('Linki mozesz znalezc tutaj:')) {
      throw new Error('TB7_REDIRECT_PAGE');
    }

    const sciagajLinkMatch = step2Response.match(/href="([^"]+\/sciagaj\/[^"]+)"/);
    if (!sciagajLinkMatch || !sciagajLinkMatch[1]) {
      console.error('[tb7-client] Step 2 failed. Could not find a /sciagaj/ link in the response.');
      if (step2Response.includes('Nieaktywne linki')) {
         throw new Error('Link okazał się nieaktywny. (Link turned out to be inactive)');
      }
      throw new Error('Błąd podczas parsowania odpowiedzi z kroku 2. (Error parsing step 2 response)');
    }
    const sciagajLink = sciagajLinkMatch[1];
    console.log(`[tb7-client] Found /sciagaj/ link: ${sciagajLink}`);

    console.log('[tb7-client] Resolving final stream URL...');
    const response = await this.getRequest(sciagajLink, false);

    if (response.status !== 302) {
      console.error(`[tb7-client] Expected a 302 redirect, but got ${response.status}`);
      throw new Error(`Nie udało się rozwiązać linku. Oczekiwano przekierowania, otrzymano status ${response.status}.`);
    }

    const finalUrl = response.headers.get('location');
    if (!finalUrl) {
      throw new Error('Nie znaleziono nagłówka "location" w odpowiedzi przekierowania.');
    }

    console.log(`[tb7-client] Resolved final stream URL: ${finalUrl}`);
    return this.formatPlayerUrl(finalUrl);
  }

  async getRequest(url, allowRedirects = false) {
    try {
      const agent = new https.Agent({ rejectUnauthorized: false });
      const res = await this.fetch(url, { method: 'GET', redirect: allowRedirects ? 'follow' : 'manual', headers: this.headers, agent });
      return res;
    } catch (err) {
      console.error('[tb7-client] getRequest error', err && err.message);
      throw err;
    }
  }

  formatPlayerUrl(url) {
    // For now, just return the clean URL to test if headers are the issue.
    return url;
  }
}

module.exports = TB7Client;
