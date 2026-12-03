# SIDEQUEST API

Alle mutierenden Endpunkte benötigen `X-CSRF-Token` und eine gültige Session. CSRF-Token: `GET /api/csrf`.

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET/PATCH /api/users/me`
- `GET /api/users/search?q=...`
- `GET /api/users/{id}`
- `GET /api/friends`
- `POST /api/friends/request`
- `POST /api/friends/accept`
- `DELETE /api/friends/{id}`
- `GET/POST /api/quests`
- `GET/PATCH/DELETE /api/quests/{id}`
- `POST /api/quests/{id}/join`
- `DELETE /api/quests/{id}/leave`
- `GET /api/map/friends`
- `POST /api/map/location`
- `GET/POST /api/conversations`
- `GET/POST /api/conversations/{id}/messages`
- `POST /api/messages/{id}/opened`
- `GET /api/streak`
