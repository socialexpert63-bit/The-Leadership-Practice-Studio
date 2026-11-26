# Physician Leadership Studio (frontend + backend)

## Run
1. Install Node 18+.
2. `cp .env.example .env` and set at least `ADMIN_TOKEN`.
3. `node server.js` then open http://localhost:3000

## What the backend does
- `POST /api/lead` saves each Readiness Check lead (and emails you if Resend is set).
- `GET/PUT /api/workspace` store everything in the dashboard (leads, clients, tasks, templates, activity) in `data/workspace.json`. Leads that arrive while the dashboard is open are never overwritten.
- `POST /api/draft` writes personalised follow-up emails with Claude (needs `ANTHROPIC_API_KEY`).
- `POST /api/chat` powers the website chatbot. The key stays on the server.
- Dashboard endpoints need the `x-admin-token` header. Rate limits and size limits are built in.

## The dashboard (Dr. Maia's side)
Today, Pipeline (drag and drop), Leads (search, filters, tags, bulk actions), Clients (progress, session log, notes), Tasks and follow-ups, Analytics, Email templates with merge fields, and Setup (backup, restore, CSV export, tracked links).

## Put it on GitHub
```
cd leadership-studio-app
git init
git add .
git commit -m "Physician Leadership Studio"
git branch -M main
git remote add origin https://github.com/YOUR-USER/leadership-studio.git
git push -u origin main
```
`.env` and `data/*.json` are git-ignored, so your keys and leads never get uploaded. Never commit real keys.

## Deploy (the backend needs a Node host)
GitHub Pages only serves static files, so it cannot run `server.js`. Connect the GitHub repo to one of these:
- **Render:** New > Blueprint > pick the repo (uses `render.yaml`). Set `ANTHROPIC_API_KEY` etc. in the dashboard. `ADMIN_TOKEN` is generated for you (see Environment tab).
- **Railway / Fly.io / any VPS:** run `node server.js` (or use the `Dockerfile`) and set the variables from `.env.example`.
- Set `DATA_DIR` to a persistent disk path, otherwise leads are lost when the host restarts.
Use HTTPS, then open the site and click "Dr. Maia's dashboard" to enter `ADMIN_TOKEN`.
