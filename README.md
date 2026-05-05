# Panel de Moderación

## Instalación local

```bash
git clone https://github.com/dadoma11/sanction-web
cd sanction-web
npm install
npm start
```

Abre http://localhost:3000 — los datos se guardan en `data/` (SQLite local).

---

## Despliegue en Fly.io (gratis, datos persistentes)

Fly.io tiene un plan gratuito con volúmenes persistentes — los datos nunca se pierden.

### 1. Instalar flyctl

```bash
# Windows (PowerShell)
pwsh -Command "iwr https://fly.io/install.ps1 -useb | iex"

# macOS / Linux
curl -L https://fly.io/install.sh | sh
```

### 2. Login y despliegue

```bash
fly auth login
fly launch --no-deploy
```

Cuando pregunte si quieres copiar la configuración de `fly.toml`, di **yes**.  
Cuando pregunte si quieres crear una base de datos PostgreSQL, di **no**.

### 3. Crear el volumen persistente

```bash
fly volumes create sanction_data --size 1 --region mad
```

> Cambia `mad` (Madrid) por la región más cercana a ti si quieres.  
> Regiones disponibles: `mad`, `cdg` (París), `lhr` (Londres), `iad` (Virginia)...

### 4. Desplegar

```bash
fly deploy
```

### 5. Abrir la app

```bash
fly open
```

---

### Actualizaciones futuras

Cada vez que hagas cambios:

```bash
git add . && git commit -m "update"
fly deploy
```

### Cómo funciona

- El volumen `sanction_data` se monta en `/data` dentro del contenedor
- Ahí se guardan: `main.db` (usuarios), `users/{id}.db` (datos por usuario), `evidence/` y `avatars/`
- El volumen **persiste entre deploys y reinicios** — los datos nunca se pierden
- Plan gratuito de Fly.io incluye 3GB de volumen gratis
