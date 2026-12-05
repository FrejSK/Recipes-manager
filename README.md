# Recipes-manager

A small app for storing recipes.

- `core/`: spoločná doménová logika (typy, filtrovanie, formátovanie).
- `app/`: mobilná aplikácia (Expo). Inštalácia: [docs/install.md](docs/install.md).
- `server/`: Worker `recepty-extract` pre AI import receptov. Pozri [server/README.md](server/README.md).
- `web/`: webová verzia (React + Cloudflare Worker `recepty-web`). Nastavenie, lokálny vývoj a nasadenie: [web/README.md](web/README.md).

Čo ostáva urobiť ručne: [docs/follow-ups.md](docs/follow-ups.md).
