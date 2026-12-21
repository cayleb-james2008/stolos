# Clip API

A clip stores a saved URL with a title.

- `GET /api/clips` returns every clip.
- `POST /api/clips` creates a clip from `{ "url": "...", "title": "..." }`.
- `GET /api/clips/:id` returns one clip.
