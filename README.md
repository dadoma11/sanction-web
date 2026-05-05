# Panel de Moderación

## Instalación local

```bash
git clone https://github.com/dadoma11/sanction-web
cd sanction-web
npm install
npm start
```

Abre http://localhost:3000 — en local usa SQLite en archivos dentro de `data/`.

---

## Despliegue en Render (gratis, datos persistentes)

Los datos se guardan en **Turso** — SQLite en la nube, plan gratuito: 500 DBs, 9 GB.

### 1. Crear cuenta en Turso

Ve a [turso.tech](https://turso.tech) y crea una cuenta gratuita.

Instala la CLI:
```bash
npm install -g @turso/cli
turso auth login
```

### 2. Crear la DB principal (usuarios)

```bash
turso db create sanction-main
turso db show sanction-main
# Copia la URL: libsql://sanction-main-<tu-usuario>.turso.io

turso db tokens create sanction-main
# Copia el token
```

### 3. Obtener token de organización (para DBs por usuario)

```bash
turso auth token
# Este token sirve para crear/acceder a todas las DBs de tu org
```

Anota también tu nombre de organización (es tu usuario de Turso).

### 4. Desplegar en Render

1. Conecta el repo en [render.com](https://render.com)
2. Render detecta `render.yaml` automáticamente
3. En **Environment Variables** añade:

| Variable | Valor |
|---|---|
| `TURSO_MAIN_URL` | `libsql://sanction-main-<tu-usuario>.turso.io` |
| `TURSO_MAIN_TOKEN` | token del paso 2 |
| `TURSO_ORG` | tu nombre de usuario de Turso |
| `TURSO_USER_TOKEN` | token del paso 3 |

4. Despliega — sin disco de pago, datos persistentes para siempre.

### Cómo funciona

- `TURSO_MAIN_URL` → DB de usuarios (login, registro)
- Cada usuario tiene su propia DB en Turso: `<org>-user-<id>.turso.io`
- Las DBs de usuario se crean automáticamente al registrarse
- Las imágenes (evidencias, avatares) se sirven desde el filesystem de Render — son efímeras, pero los datos numéricos (sanciones, tickets, historial) persisten siempre en Turso

> **Nota sobre imágenes:** En el plan gratuito de Render el filesystem se resetea en cada deploy. Los contadores, historial y objetivos persisten siempre. Si necesitas que las imágenes también persistan, añade un Render Disk de 1GB (~$0.25/mes).
