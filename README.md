# SIDEQUEST

SIDEQUEST ist eine mobile-first Social-App für spontane Sidequests. Das MVP verwendet Vanilla JavaScript, PHP 8.3+, REST, PDO und MySQL 8.

## Installation
```bash
cp .env.example .env
mysql -u root < database/migrations/001_initial.sql
cd public
php -S 127.0.0.1:8080 index.php
```

Öffne `http://127.0.0.1:8080`.

## Sicherheit
- Argon2id-Password-Hashing
- HTTP-only, SameSite Sessions
- CSRF-Token für mutierende API-Aufrufe
- Prepared Statements
- Zugriffsschutz für Chats und Sidequests
- Standortfreigabe ist standardmäßig deaktiviert

## Verschlüsselung
Das MVP transportiert Chat-Nachrichten über ein Feld namens `ciphertext` und erlaubt erst einmal keine Behauptung über vollständige Ende-zu-Ende-Verschlüsselung. Für eine echte E2E-Implementierung müssen Geräte-Identitäten, Libsodium/X25519-verschlüsselte Per-Device-Session-Keys und lokale Schlüssel-Speicherung ergänzt werden. Der aktuelle Demo-Pfad ist daher nicht als kryptografisch sichere E2E-Funktion zu bewerben.
