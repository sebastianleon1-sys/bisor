# Sistema Obras

Sistema para gestion de obras con backend en Express/PostgreSQL y frontend en React/Vite.

## Requisitos

- Node.js 20 o superior
- npm
- Docker y Docker Compose para PostgreSQL

## Configuracion inicial

1. Instalar dependencias:

```bash
npm install
npm --prefix backend install
npm --prefix frontend install
```

2. Crear los archivos de entorno desde las plantillas:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

3. Revisar `backend/.env` y cambiar `JWT_SECRET` antes de usar el sistema con datos reales.

4. Levantar la base de datos:

```bash
docker compose up -d
```

5. Ejecutar migraciones:

```bash
npm run migrate
```

6. Crear un superadmin, si corresponde:

```bash
npm run create:superadmin
```

## Ejecucion en red local

La configuracion incluida deja el sistema listo para usarse en la IP:

```text
Frontend: http://192.168.100.127:5173
Backend:  http://192.168.100.127:3000
```

Para levantarlo, usa dos terminales:

```bash
npm run dev:backend
```

```bash
npm run dev:frontend -- --host 0.0.0.0
```

Si cambia la IP del equipo, actualiza:

- `backend/.env`: `FRONTEND_URL`
- `frontend/.env`: `VITE_API_URL` y `VITE_SOCKET_URL`

## Scripts utiles

```bash
npm run build
npm run lint
npm run format:check
```

## Antes de subir a GitHub

- No subir archivos `.env` con secretos reales.
- No subir `node_modules`, `frontend/dist`, logs ni respaldos de base de datos.
- Usar datos demo o anonimizados si el repositorio sera publico.
- Crear primero un repositorio privado si el proyecto todavia contiene configuracion local sensible.
