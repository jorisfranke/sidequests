# SIDEQUEST

SIDEQUEST ist eine mobile-first Social-App für spontane Sidequests. Das MVP verwendet Vanilla JavaScript, PHP 8.3+, REST, PDO und MySQL 8.

## Lokal starten
```bash
cp .env.example .env
php database/migrate.php
npm install
npm run build
php -S 127.0.0.1:8080 -t . index.php
```

Öffne danach `http://127.0.0.1:8080`. Das Frontend ist React/TypeScript (TSX) und wird mit Vite in `public/build` kompiliert. Das Backend bleibt PHP 8.3+ mit MySQL. Während der Frontend-Entwicklung `php -S 127.0.0.1:8080 -t . index.php` starten und in einem zweiten Terminal `npm run dev`; Vite leitet `/api` an PHP weiter.

Das Projektverzeichnis kann mit Apache als DocumentRoot gehostet werden; `.htaccess` leitet die Root- und API-Aufrufe an den PHP-Frontcontroller und sperrt Quellcode sowie Konfigurationsdateien. Vor dem Hosting `npm run build` ausführen. Bei Nginx muss dieselbe Weiterleitung in der Server-Konfiguration eingerichtet werden.

## Sicherheit
- Argon2id-Password-Hashing
- HTTP-only, SameSite Sessions
- CSRF-Token für mutierende API-Aufrufe
- Prepared Statements
- Zugriffsschutz für Chats und Sidequests
- Standortfreigabe ist standardmäßig deaktiviert

## Verschlüsselung
Das MVP transportiert Chat-Nachrichten über ein Feld namens `ciphertext` und erlaubt erst einmal keine Behauptung über vollständige Ende-zu-Ende-Verschlüsselung. Für eine echte E2E-Implementierung müssen Geräte-Identitäten, Libsodium/X25519-verschlüsselte Per-Device-Session-Keys und lokale Schlüssel-Speicherung ergänzt werden. Der aktuelle Demo-Pfad ist daher nicht als kryptografisch sichere E2E-Funktion zu bewerben.
