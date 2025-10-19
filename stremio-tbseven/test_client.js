const TB7Client = require('./tb7-client');
const parser = require('./parser');

// --- Konfiguracja ---
const SEARCH_QUERY = 'winrar'; // Czego szukamy? Wybierz coś, co ma małe pliki.
// -------------------

async function runTest() {
  console.log('--- Rozpoczynanie testu lokalnego dla TB7Client ---');

  // 1. Sprawdzenie danych logowania
  const username = process.env.TB7_USERNAME;
  const password = process.env.TB7_PASSWORD;

  if (!username || !password) {
    console.error('BŁĄD: Zmienne środowiskowe TB7_USERNAME i TB7_PASSWORD nie są ustawione.');
    console.error('Ustaw je przed uruchomieniem skryptu, np.:');
    console.error("export TB7_USERNAME='twoj_login'");
    console.error("export TB7_PASSWORD='twoje_haslo'");
    process.exit(1);
  }

  const client = new TB7Client();

  try {
    // 2. Logowanie
    console.log(`Logowanie jako ${username}...`);
    await client.ensureLogin(username, password);
    console.log('Zalogowano pomyślnie.');

    // 3. Wyszukiwanie
    console.log(`Wyszukiwanie frazy: "${SEARCH_QUERY}"...`);
    const searchHtml = await client.search(SEARCH_QUERY);
    const searchResults = parser.parseSearchResults(searchHtml);

    if (!searchResults || searchResults.length === 0) {
      console.error('Nie znaleziono żadnych wyników w wyszukiwarce.');
      return;
    }
    console.log(`Znaleziono ${searchResults.length} wyników.`);

    // 4. Wybór pierwszego linku z listy
    const firstResult = searchResults[0];
    const intermediateLink = firstResult.input;
    console.log(`Wybrano pierwszy wynik: ${firstResult.label}`);
    console.log(`Link pośredni: ${intermediateLink}`);

    // 5. Generowanie linku do streamu
    console.log('Rozpoczynanie procesu generowania linku do streamu...');
    const streamUrl = await client.getStreamUrl(intermediateLink);

    // 6. Sukces
    console.log('\n--------------------------------------------------');
    console.log('✅ SUKCES! Udało się wygenerować link do streamu.');
    console.log('Finalny link:', streamUrl);
    console.log('--------------------------------------------------');

  } catch (error) {
    console.error('\n--------------------------------------------------');
    console.error('❌ BŁĄD! Coś poszło nie tak podczas testu:');
    console.error(error);
    console.log('--------------------------------------------------');
    process.exit(1);
  }
}

runTest();
