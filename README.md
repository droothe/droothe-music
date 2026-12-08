# Droothe Music

Droothe Music is a self-hosted Discord music bot and real-time web player for private servers. It combines Discord voice playback, live queue and DSP audio filter controls, saved server playlists, listening analytics, and a responsive web dashboard in a single Node.js process.

---

## Requirements

- **Node.js** `20.0.0` or newer
- **npm** `9.0.0` or newer
- **FFmpeg** is bundled automatically via `ffmpeg-static` (no separate Lavalink server required)
- A **Discord Application & Bot** created in the [Discord Developer Portal](https://discord.com/developers/applications)
- A public HTTPS URL when deploying outside `localhost`

---

## Discord Application Setup

1. Create a new application at <https://discord.com/developers/applications>.
2. Navigate to the **Bot** tab, click **Reset Token**, and copy your **Bot Token**.
3. Under **Privileged Gateway Intents**, enable:
   - **Presence Intent**
   - **Server Members Intent**
   - **Message Content Intent**
   - Click **Save Changes**.
4. Navigate to **OAuth2** and copy your **Client ID** and **Client Secret**.
5. Under **OAuth2 -> Redirects**, add your callback URL and click **Save Changes**:
   - **Local:** `http://localhost:3000/auth/discord/callback`
   - **Production:** `https://your-domain.com/auth/discord/callback`
6. Open **OAuth2 -> URL Generator**:
   - Under **Scopes**, check `bot` and `applications.commands`.
   - Under **Bot Permissions**, check `Administrator` (or select `View Channels`, `Connect`, `Speak`, `Use Voice Activity`, `Send Messages`, `Embed Links`, and `Read Message History`).
   - Open the generated invite URL in your browser and add the bot to your server.

---

## Installation

```bash
npm install
cp .env.example .env
npm run build
npm start
On Windows PowerShell, copy the environment template with:

PowerShell
Copy-Item .env.example .env
Environment Variables
Kod snippet'i
DISCORD_TOKEN=your_bot_token
CLIENT_ID=your_discord_application_id
CLIENT_SECRET=your_discord_oauth_client_secret
REDIRECT_URI=http://localhost:3000/auth/discord/callback
GUILD_ID=optional_single_server_id
PORT=3000
SESSION_SECRET=replace_with_a_long_random_string
SPOTIFY_CLIENT_ID=optional
SPOTIFY_CLIENT_SECRET=optional
Set GUILD_ID to register slash commands immediately for a single server. Leave it empty to register commands globally.

SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET are optional and enable direct Spotify track/playlist metadata resolution.

Development
Bash
npm run dev
Bot & API: http://localhost:3000

Vite Dashboard: http://localhost:5173

The development server automatically proxies API and WebSocket traffic to the bot process.

Production
Bash
npm run build
npm start
The bot serves the compiled dashboard from apps/web/dist on PORT. The SQLite database is created automatically at:

Plaintext
data/droothe-music.sqlite
When hosting on a VPS, use a reverse proxy such as Caddy or Nginx for HTTPS and keep both the data directory and .env file backed up.

Slash Commands
Playback: /play, /search, /pause, /resume, /skip, /stop, /previous

Queue & Controls: /queue, /nowplaying, /volume, /loop, /shuffle, /seek, /remove, /clear

Audio & Utilities: /filter, /247, /lyrics

Playlists: /playlist save, /playlist load

DJ Controls
Configure a dedicated DJ Role and DJ-Only Controls directly from the Settings tab in the web dashboard. Users with Discord's Manage Server permission always retain access to protected controls.

Support & License
Licensed for single-server / personal commercial use by Droothe Design. Redistribution or resale of source files is prohibited.

For setup assistance or bug reports, contact Droothe Design via BuiltByBit direct messages.