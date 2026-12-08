# Droothe Music

Droothe Music is a commercial Discord music bot and real-time web player for private servers. It combines Discord voice playback, queue and filter controls, server playlists, analytics, and a responsive dashboard in one Node.js process.

## Requirements

- Node.js 20 or newer
- npm 9 or newer
- FFmpeg is bundled through `ffmpeg-static`; no separate Lavalink server is required
- A Discord application and bot in the Discord Developer Portal
- A public HTTPS URL when deploying outside localhost

## Discord Application Setup

1. Create an application at <https://discord.com/developers/applications>.
2. Create a bot user and copy its token.
3. Enable `Guild Members` and `Guild Voice States` gateway intents when required.
4. Add the bot to a server with permission to:
   - View Channels
   - Connect
   - Speak
   - Send Messages
   - Embed Links
5. Create an OAuth2 redirect URL:
   - Local: `http://localhost:3000/auth/discord/callback`
   - Production: `https://your-domain/auth/discord/callback`
6. Register the redirect URL in the Discord application's OAuth2 settings.

## Installation

```bash
npm install
cp .env.example .env
npm run build
npm start
```

On Windows PowerShell, copy the environment template with:

```powershell
Copy-Item .env.example .env
```

## Environment Variables

```dotenv
DISCORD_TOKEN=your_bot_token
CLIENT_ID=your_discord_application_id
CLIENT_SECRET=your_discord_o_auth_client_secret
REDIRECT_URI=http://localhost:3000/auth/discord/callback
GUILD_ID=optional_single_server_id
PORT=3000
SESSION_SECRET=replace_with_a_long_random_string
SPOTIFY_CLIENT_ID=optional
SPOTIFY_CLIENT_SECRET=optional
```

Set `GUILD_ID` to register slash commands only for that server during testing. Leave it empty to register commands globally.

## Development

```bash
npm run dev
```

- Bot and API: `http://localhost:3000`
- Vite dashboard: `http://localhost:5173`

The development server proxies API and WebSocket traffic to the bot process.

## Production

```bash
npm run build
npm start
```

The bot serves the compiled dashboard from `apps/web/dist` on `PORT`. SQLite data is created automatically at:

```text
data/droothe-music.sqlite
```

Use a reverse proxy such as Caddy or Nginx for HTTPS. Persist the `data` directory and `.env` file.

## Slash Commands

- `/play`, `/search`, `/pause`, `/resume`, `/skip`, `/stop`, `/previous`
- `/queue`, `/nowplaying`, `/volume`, `/loop`, `/shuffle`, `/seek`
- `/remove`, `/clear`, `/filter`, `/247`, `/lyrics`
- `/playlist save`, `/playlist load`

## DJ Controls

Configure a DJ role and DJ-only mode from the server settings API or dashboard settings panel. Users with `Manage Server` remain able to use protected controls.

## Distribution Assets

The application logo is sourced from `public/droothe-music.svg`. A 512 x 512 PNG export is stored at `public/droothe-music.png` and is also copied into the dashboard build.
