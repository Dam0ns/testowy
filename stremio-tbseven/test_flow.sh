#!/bin/bash

# Przejdź do katalogu dodatku
cd "$(dirname "$0")"

echo "Zatrzymywanie poprzedniej instancji serwera (jeśli istnieje)..."
killall node || true
sleep 1

if [ -z "$TB7_USERNAME" ] || [ -z "$TB7_PASSWORD" ]; then
    echo "BŁĄD: Zmienne środowiskowe TB7_USERNAME i TB7_PASSWORD nie są ustawione."
    echo "Ustaw je przed uruchomieniem skryptu, np.:"
    echo "export TB7_USERNAME='twoj_login'"
    echo "export TB7_PASSWORD='twoje_haslo'"
    exit 1
fi

echo "Uruchamianie serwera w tle (logi w pliku server.log)..."
node index.js > server.log 2>&1 &
SERVER_PID=$!
sleep 3 # Daj serwerowi chwilę na start

# Sprawdź, czy serwer nadal działa
if ! ps -p $SERVER_PID > /dev/null; then
   echo "BŁĄD: Serwer nie uruchomił się poprawnie. Sprawdź logi:"
   cat server.log
   exit 1
fi

echo "Wyszukiwanie 'winrar'..."
# Użyj jq do wyciągnięcia ID pierwszego wyniku
# Używamy --unbuffered, aby jq działało poprawnie w potokach
INTERMEDIATE_ID=$(curl -s "http://localhost:7000/catalog/movie/tb7-search/search=winrar.json" | jq -r '.metas[0].id')

if [ -z "$INTERMEDIATE_ID" ] || [ "$INTERMEDIATE_ID" == "null" ]; then
  echo "Nie znaleziono żadnych wyników dla 'winrar' lub błąd w odpowiedzi serwera."
  echo "Logi serwera:"
  cat server.log
  kill $SERVER_PID
  exit 1
fi

echo "Znaleziono ID zasobu: $INTERMEDIATE_ID"
echo "Żądanie wygenerowania linku do streamu..."

# Wyślij żądanie o stream, co uruchomi logikę generowania linku
curl -s "http://localhost:7000/stream/movie/${INTERMEDIATE_ID}.json" > /dev/null

echo "Zakończono żądanie. Czekam chwilę na przetworzenie i sprawdzam logi..."
sleep 8 # Daj więcej czasu na rozwiązanie linku, które może wymagać kilku zapytań HTTP

echo "--- OSTATNIE LOGI SERWERA ---"
tail -n 30 server.log
echo "-----------------------------"

# Zatrzymaj serwer
kill $SERVER_PID
echo "Serwer zatrzymany."

echo "Sprawdź powyższe logi w poszukiwaniu 'Successfully generated stream link' lub 'Resolved final stream URL'."
