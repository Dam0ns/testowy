const fs = require('fs');
const path = require('path');
const secure = require('../lib/secure');

const TOKENS_FILE = path.join(__dirname, '..', 'data', 'tokens.json');
const TOKEN_STORE_KEY = process.env.TOKEN_STORE_KEY || null;

function writeEmpty() {
  const empty = {};
  if (TOKEN_STORE_KEY) {
    const enc = secure.encrypt(JSON.stringify(empty), TOKEN_STORE_KEY);
    fs.writeFileSync(TOKENS_FILE, enc, { encoding: 'utf8' });
    console.log('Wrote encrypted empty tokens');
  } else {
    fs.writeFileSync(TOKENS_FILE, JSON.stringify(empty, null, 2), { encoding: 'utf8' });
    console.log('Wrote plain empty tokens');
  }
}

writeEmpty();
