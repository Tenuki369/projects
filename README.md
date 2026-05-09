# SEI Terminal Web

Live frontend for SEI Terminal v1.0. Consumes the Cloudflare Worker backend.

## Deploy (2 minutes)

```bash
npm install
npm run deploy
```

The `deploy` script builds the app and deploys it to Cloudflare Pages in a single command. You're already logged in via `wrangler login` from the backend deploy, so it just works.

Output will be something like:
```
✨ Deployment complete! Take a peek over at https://sei-terminal.pages.dev
```

That URL is your live terminal. Open it on your phone, bookmark it, share it.

## Local development

```bash
npm run dev
```

Opens at http://localhost:5173 with hot-reload.

## Project structure

```
sei-terminal-web/
├── index.html          Entry point
├── vite.config.js      Vite config
├── package.json
└── src/
    ├── main.jsx        React bootstrap
    └── App.jsx         Terminal component (879 lines)
```

## Backend

Points at: `https://sei-terminal-api.grirajbains62.workers.dev`

Polls every 60 seconds. If you change the backend URL, update `API_BASE` at the top of `src/App.jsx`.

## Updating

After code changes:
```bash
npm run deploy
```

Same command. Cloudflare Pages serves the new version globally in ~10 seconds.
