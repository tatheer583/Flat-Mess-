# Flat Mess

A flat-household management app for the daily menu and cooking rota, shared
expenses, monthly settlements, reminders, and an optional AI cooking/budget
assistant.

## Requirements

- Node.js 22.12 or newer
- npm

## Run locally

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

Open the local URL printed by the server (usually `http://localhost:3000`).
The app's core menu, rota, and expense features work without external API keys.
Set `GEMINI_API_KEY` in your private `.env` file to enable the assistant.
WhatsApp Cloud API credentials are optional and only needed for direct message
delivery.

The local server stores its state under `.data/`. Signed-in workspace data is
also synchronized to the configured Firebase project. Do not commit `.env` or
put private API credentials in frontend code.

## Validate and build

```powershell
npm run lint
npm test
npm run build
```

## Production

Build the frontend with `npm run build`, then run `npm start` with
`NODE_ENV=production` and the required environment variables configured in the
deployment platform's secret manager.
