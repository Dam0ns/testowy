stremio-tbseven

Prototyp Stremio addonu dla tb7.pl

Uruchomienie lokalne:

1. Zainstaluj zależności:

```bash
npm install
```

2. Ustaw zmienne środowiskowe z danymi konta TB7 (jeśli chcesz korzystać z funkcji wymagających logowania):

```bash
export TB7_USERNAME="twoj_login"
export TB7_PASSWORD="twoje_haslo"
```

3. Uruchom addon:

```bash
stremio-tbseven

Prototyp Stremio addonu dla tb7.pl

Uruchomienie lokalne (zalecane: Docker):

1) Uruchom przez Docker (nie wymaga instalacji Node/npm lokalnie):

```bash
# zbuduj obraz
docker build -t stremio-tb7 .

# lub użyj docker-compose (wczyta TB7_USERNAME/TB7_PASSWORD z twojego środowiska)
docker compose up --build -d
```

2) Ustaw zmienne środowiskowe (jeśli uruchamiasz bez docker-compose)

```bash
export TB7_USERNAME="twoj_login"
export TB7_PASSWORD="twoje_haslo"
docker run -e TB7_USERNAME -e TB7_PASSWORD -p 7000:7000 stremio-tb7
```

3) Dodaj manifest w Stremio: otwórz Stremio -> Add-ons -> Remote Add-on i wklej:

http://<twoj-host>:7000/manifest.json

Testy ręczne:
- manifest: http://localhost:7000/manifest.json
- API: http://localhost:7000/api

Uwaga: to prototyp — zabezpieczenie danych, trwałe przechowywanie sesji i obsługa błędów wymaga dopracowania.
