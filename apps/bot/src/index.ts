import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { createServer } from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import session from 'express-session';
import cors from 'cors';
import { WebSocketServer, WebSocket } from 'ws';
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  Events,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type GuildMember
} from 'discord.js';
import { Client } from 'discord.js';
import { Player, QueryType, Track } from 'discord-player';
import { DefaultExtractors } from '@discord-player/extractor';
import ffmpeg from 'ffmpeg-static';
import { MusicDatabase, type StoredTrack } from './db.js';
import { queueLoopMode, serializeTrack, type PlayerState } from './state.js';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

declare global {
  namespace Express {
    interface Request {
      user?: { id: string; username: string; guildId?: string };
    }
  }
}

const token = process.env.DISCORD_TOKEN ?? '';
const clientId = process.env.CLIENT_ID ?? '';
const clientSecret = process.env.CLIENT_SECRET;
const redirectUri = process.env.REDIRECT_URI ?? 'http://localhost:3000/auth/discord/callback';
const port = Number(process.env.PORT ?? 3000);
const guildId = process.env.GUILD_ID;

const missingEnvironment = ['DISCORD_TOKEN', 'CLIENT_ID'].filter(name => !process.env[name]);
if (missingEnvironment.length) {
  throw new Error(`Missing required environment variables: ${missingEnvironment.join(', ')}. Set them in the project root .env file.`);
}

const database = new MusicDatabase();
const client = new Client({ intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates] });
const player = new Player(client);
if (ffmpeg) process.env.FFMPEG_PATH = ffmpeg;

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());
app.use(session({
  secret: process.env.SESSION_SECRET ?? 'change-this-session-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { secure: false, sameSite: 'lax' }
}));

const server = createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(type = 'state'): void {
  const guildIds = [...client.guilds.cache.keys()];
  for (const socket of wss.clients) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, payload: getAllStates(guildIds) }));
  }
}

function djAllowed(interaction: ChatInputCommandInteraction): boolean {
  if (!interaction.guildId) return false;
  const settings = database.getGuildSettings(interaction.guildId);
  if (!settings.dj_only_mode) return true;
  if (!interaction.member) return false;
  const member = interaction.member as GuildMember;
  if (member.permissions?.has('ManageGuild')) return true;
  return settings.dj_role_id ? member.roles.cache.has(settings.dj_role_id) : false;
}

function getState(guildIdValue: string): PlayerState {
  const guild = client.guilds.cache.get(guildIdValue);
  const queue = player.nodes.get(guildIdValue);
  const current = queue?.currentTrack;
  const voice = guild?.members.me?.voice;
  return {
    guildId: guildIdValue,
    guildName: guild?.name ?? 'Droothe Server',
    connected: Boolean(voice?.channelId),
    voiceChannelId: voice?.channelId ?? null,
    voiceChannelName: voice?.channel?.name ?? null,
    playing: Boolean(queue?.isPlaying()),
    paused: Boolean(queue?.node.isPaused()),
    position: queue?.node.streamTime ?? 0,
    volume: queue?.node.volume ?? database.getGuildSettings(guildIdValue).default_volume,
    loopMode: queue ? queueLoopMode(queue) : 'off',
    activeFilter: (queue as unknown as { _drootheFilter?: string } | undefined)?._drootheFilter ?? 'off',
    current: current ? serializeTrack(current) : null,
    queue: queue ? queue.tracks.toArray().map(serializeTrack) : []
  };
}

function getAllStates(guildIds: string[]): PlayerState[] {
  return guildIds.map(getState);
}

async function search(query: string, limit = 10) {
  const result = await player.search(query, { requestedBy: undefined });
  if (!result.hasTracks()) return [];
  return result.tracks.slice(0, limit);
}

async function playInGuild(guildIdValue: string, channelId: string, query: string, requestedBy?: { id: string; username: string }) {
  const guild = client.guilds.cache.get(guildIdValue);
  const channel = guild?.channels.cache.get(channelId);
  if (!guild || !channel || !channel.isVoiceBased()) throw new Error('Voice channel not found');
  const member = requestedBy ? { id: requestedBy.id, username: requestedBy.username } : undefined;
  const result = await player.play(channel, query, {
    requestedBy: member as never,
    nodeOptions: { volume: database.getGuildSettings(guildIdValue).default_volume, leaveOnEmpty: true, leaveOnEnd: false }
  });
  return result.track;
}

const commands = [
  new SlashCommandBuilder().setName('play').setDescription('Play or queue a song').addStringOption(o => o.setName('query').setDescription('Song, URL, or playlist').setRequired(true)),
  new SlashCommandBuilder().setName('search').setDescription('Search and choose a track').addStringOption(o => o.setName('query').setDescription('Search query').setRequired(true)),
  new SlashCommandBuilder().setName('pause').setDescription('Pause playback'),
  new SlashCommandBuilder().setName('resume').setDescription('Resume playback'),
  new SlashCommandBuilder().setName('skip').setDescription('Skip the current track'),
  new SlashCommandBuilder().setName('stop').setDescription('Stop playback and clear the queue'),
  new SlashCommandBuilder().setName('previous').setDescription('Play the previous track'),
  new SlashCommandBuilder().setName('queue').setDescription('Show the current queue'),
  new SlashCommandBuilder().setName('nowplaying').setDescription('Show the now playing panel'),
  new SlashCommandBuilder().setName('volume').setDescription('Set volume').addIntegerOption(o => o.setName('level').setDescription('Volume from 1 to 150').setRequired(true)),
  new SlashCommandBuilder().setName('loop').setDescription('Change loop mode').addStringOption(o => o.setName('mode').setDescription('Playback loop mode').setRequired(true).addChoices(
    { name: 'Off', value: 'off' }, { name: 'Track', value: 'track' }, { name: 'Queue', value: 'queue' }, { name: 'Autoplay', value: 'autoplay' })),
  new SlashCommandBuilder().setName('shuffle').setDescription('Shuffle the queue'),
  new SlashCommandBuilder().setName('seek').setDescription('Seek to a timestamp').addStringOption(o => o.setName('timestamp').setDescription('For example 1:30').setRequired(true)),
  new SlashCommandBuilder().setName('remove').setDescription('Remove a queued track').addIntegerOption(o => o.setName('position').setDescription('Queue position to remove').setRequired(true)),
  new SlashCommandBuilder().setName('clear').setDescription('Clear the queue'),
  new SlashCommandBuilder().setName('filter').setDescription('Apply an audio filter').addStringOption(o => o.setName('preset').setDescription('Audio filter preset').setRequired(true).addChoices(
    { name: 'Off', value: 'off' }, { name: 'Bass Boost', value: 'bassboost' }, { name: 'Nightcore', value: 'nightcore' },
    { name: 'Vaporwave', value: 'vaporwave' }, { name: '8D', value: '8d' }, { name: 'Karaoke', value: 'karaoke' }, { name: 'Lo-Fi', value: 'lofi' })),
  new SlashCommandBuilder().setName('247').setDescription('Toggle 24/7 stay-in-channel mode'),
  new SlashCommandBuilder().setName('lyrics').setDescription('Find lyrics for the current track'),
  new SlashCommandBuilder().setName('playlist').setDescription('Manage server playlists').addSubcommand(s => s.setName('save').setDescription('Save the queue').addStringOption(o => o.setName('name').setDescription('Name of the playlist').setRequired(true)))
    .addSubcommand(s => s.setName('load').setDescription('Load a saved playlist').addStringOption(o => o.setName('name').setDescription('Name of the playlist').setRequired(true)))
];

function progressBar(position: number, duration: number): string {
  if (!duration) return '──────────';
  const filled = Math.max(0, Math.min(10, Math.round((position / duration) * 10)));
  return '▓'.repeat(filled) + '░'.repeat(10 - filled);
}

function nowPlayingEmbed(guildIdValue: string): EmbedBuilder {
  const state = getState(guildIdValue);
  const settings = database.getGuildSettings(guildIdValue);
  if (!state.current) return new EmbedBuilder().setColor(settings.embed_color as `#${string}`).setDescription('Nothing is playing.');
  return new EmbedBuilder()
    .setColor(settings.embed_color as `#${string}`)
    .setTitle(state.current.title)
    .setAuthor({ name: settings.brand_name })
    .setDescription(`${progressBar(state.position, state.current.duration)}\nRequested by ${state.current.requesterName}`)
    .setThumbnail(state.current.thumbnail)
    .addFields(
      { name: 'Volume', value: `${state.volume}%`, inline: true },
      { name: 'Loop', value: state.loopMode, inline: true },
      { name: 'Filter', value: state.activeFilter, inline: true }
    );
}

async function applyFilter(queue: ReturnType<typeof player.nodes.get>, preset: string): Promise<void> {
  if (!queue) return;
  const filterApi = queue.filters as unknown as {
    ffmpeg?: { setFilters?: (filters: string[]) => Promise<void> | void; toggle?: (filters: string[]) => Promise<void> | void };
  };
  const map: Record<string, string[]> = {
    off: [],
    bassboost: ['bass=g=12'],
    nightcore: ['aresample=48000', 'asetrate=48000*1.25'],
    vaporwave: ['aresample=48000', 'asetrate=48000*0.8'],
    '8d': ['apulsator=hz=0.09'],
    karaoke: ['stereotools=mlev=0.03'],
    lofi: ['aecho=0.8:0.88:60:0.4', 'lowpass=f=2200']
  };
  await filterApi.ffmpeg?.setFilters?.(map[preset] ?? []);
  (queue as unknown as { _drootheFilter?: string })._drootheFilter = preset;
}

async function handleInteraction(interaction: ChatInputCommandInteraction): Promise<void> {
  if (!interaction.inGuild() || !interaction.guildId) return;
  await interaction.deferReply();
  const queue = player.nodes.get(interaction.guildId);
  const name = interaction.commandName;
  const member = interaction.member as GuildMember;

  try {
    if (name === 'play') {
      const channel = member.voice.channel;
      if (!channel) return void await interaction.editReply('Join a voice channel first.');
      const query = interaction.options.getString('query', true);
      await player.play(channel, query, { requestedBy: interaction.user as never, nodeOptions: { volume: database.getGuildSettings(interaction.guildId).default_volume } });
      await interaction.editReply(`Added **${query}** to the queue.`);
    } else if (name === 'search') {
      const tracks = await search(interaction.options.getString('query', true), 5);
      if (!tracks.length) return void await interaction.editReply('No results found.');
      const embed = new EmbedBuilder().setTitle('Search Results').setDescription(tracks.map((t, i) => `**${i + 1}.** ${t.title} — ${t.author}`).join('\n'));
      const buttons = tracks.slice(0, 5).map((_, i) => new ButtonBuilder().setCustomId(`search_${i}`).setLabel(`${i + 1}`).setStyle(ButtonStyle.Primary));
      await interaction.editReply({ embeds: [embed], components: [new ActionRowBuilder<ButtonBuilder>().addComponents(buttons)] });
      const response = await interaction.fetchReply();
      void response.createMessageComponentCollector({ time: 30_000, max: 1 }).on('collect', async button => {
        const channel = member.voice.channel;
        if (!channel) return void await button.reply({ content: 'Join a voice channel first.', ephemeral: true });
        await player.play(channel, tracks[Number(button.customId.split('_')[1])].url, { requestedBy: interaction.user as never });
        await button.reply({ content: 'Track added.', ephemeral: true });
        broadcast();
      });
    } else if (!djAllowed(interaction)) {
      await interaction.editReply('This action requires the DJ role or Manage Server permission.');
    } else if (name === 'pause') {
      queue?.node.pause();
      await interaction.editReply('Playback paused.');
    } else if (name === 'resume') {
      queue?.node.resume();
      await interaction.editReply('Playback resumed.');
    } else if (name === 'skip') {
      queue?.node.skip();
      await interaction.editReply('Skipped the current track.');
    } else if (name === 'stop') {
      queue?.delete();
      await interaction.editReply('Stopped playback and cleared the queue.');
    } else if (name === 'previous') {
      await queue?.history.previous();
      await interaction.editReply('Returned to the previous track.');
    } else if (name === 'queue') {
      if (!queue?.currentTrack) return void await interaction.editReply('The queue is empty.');
      const tracks = queue.tracks.toArray();
      const page = tracks.slice(0, 10).map((t, i) => `**${i + 1}.** ${t.title}`).join('\n');
      await interaction.editReply({ embeds: [new EmbedBuilder().setTitle('Queue').setDescription(page)] });
    } else if (name === 'nowplaying') {
      await interaction.editReply({
        embeds: [nowPlayingEmbed(interaction.guildId)],
        components: [new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder().setCustomId('np_previous').setLabel('Previous').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('np_pause').setLabel(queue?.node.isPaused() ? 'Resume' : 'Pause').setStyle(ButtonStyle.Primary),
          new ButtonBuilder().setCustomId('np_skip').setLabel('Skip').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('np_loop').setLabel('Loop').setStyle(ButtonStyle.Secondary),
          new ButtonBuilder().setCustomId('np_stop').setLabel('Stop').setStyle(ButtonStyle.Danger)
        )]
      });
    } else if (name === 'volume') {
      const level = interaction.options.getInteger('level', true);
      if (level < 1 || level > 150) return void await interaction.editReply('Volume must be between 1 and 150.');
      queue?.node.setVolume(level);
      await interaction.editReply(`Volume set to **${level}%**.`);
    } else if (name === 'loop') {
      const mode = interaction.options.getString('mode', true);
      const modes: Record<string, number> = { off: 0, track: 1, queue: 2, autoplay: 3 };
      queue?.setRepeatMode(modes[mode] as never);
      await interaction.editReply(`Loop mode set to **${mode}**.`);
    } else if (name === 'shuffle') {
      queue?.tracks.shuffle();
      await interaction.editReply('Queue shuffled.');
    } else if (name === 'seek') {
      const timestamp = interaction.options.getString('timestamp', true);
      const parts = timestamp.split(':').map(Number);
      const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts.length === 2 ? parts[0] * 60 + parts[1] : parts[0];
      await queue?.node.seek(seconds * 1000);
      await interaction.editReply(`Seeked to **${timestamp}**.`);
    } else if (name === 'remove') {
      const position = interaction.options.getInteger('position', true);
      const track = queue?.tracks.at(position - 1);
      if (!track) return void await interaction.editReply('That queue position does not exist.');
      queue?.tracks.remove((candidate) => candidate.url === track.url);
      await interaction.editReply(`Removed **${track.title}**.`);
    } else if (name === 'clear') {
      queue?.clear();
      await interaction.editReply('Queue cleared.');
    } else if (name === 'filter') {
      await applyFilter(queue, interaction.options.getString('preset', true));
      await interaction.editReply('Audio filter updated.');
    } else if (name === '247') {
      const settings = database.getGuildSettings(interaction.guildId);
      const stay247 = settings.stay_247 ? 0 : 1;
      database.updateGuildSettings(interaction.guildId, { stay_247: stay247 });
      await interaction.editReply(`24/7 mode **${stay247 ? 'enabled' : 'disabled'}**.`);
    } else if (name === 'lyrics') {
      await interaction.editReply(queue?.currentTrack ? `Lyrics search: https://www.google.com/search?q=${encodeURIComponent(`${queue.currentTrack.author} ${queue.currentTrack.title} lyrics`)}` : 'Nothing is playing.');
    } else if (name === 'playlist') {
      const subcommand = interaction.options.getSubcommand();
      const nameValue = interaction.options.getString('name', true);
      if (subcommand === 'save') {
        if (!djAllowed(interaction)) return void await interaction.editReply('DJ permission required.');
        const tracks = queue?.tracks.toArray().map(t => {
          const s = serializeTrack(t);
          return { title: s.title, author: s.author, url: s.url, thumbnail: s.thumbnail, duration: s.duration, requestedById: s.requesterId, requestedByName: s.requesterName } satisfies StoredTrack;
        }) ?? [];
        if (queue?.currentTrack) tracks.unshift({ title: queue.currentTrack.title, author: queue.currentTrack.author, url: queue.currentTrack.url, thumbnail: queue.currentTrack.thumbnail ?? '', duration: queue.currentTrack.durationMS, requestedById: interaction.user.id, requestedByName: interaction.user.username });
        database.savePlaylist(interaction.guildId, nameValue, interaction.user.id, interaction.user.username, tracks);
        await interaction.editReply(`Saved playlist **${nameValue}**.`);
      } else {
        const playlist = database.getPlaylists(interaction.guildId).find(p => p.name === nameValue);
        if (!playlist) return void await interaction.editReply('Playlist not found.');
        const channel = member.voice.channel;
        if (!channel) return void await interaction.editReply('Join a voice channel first.');
        for (const track of playlist.tracks) await player.play(channel, track.url, { requestedBy: interaction.user as never });
        await interaction.editReply(`Loaded **${playlist.name}**.`);
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : 'An unexpected playback error occurred.';
    await interaction.editReply(`Playback error: ${message}`);
  }
  broadcast();
}

client.on(Events.InteractionCreate, async interaction => {
  if (interaction.isChatInputCommand()) await handleInteraction(interaction);
  if (interaction.isButton()) {
    if (!interaction.inGuild()) return;
    if (interaction.customId.startsWith('np_')) {
      if (!djAllowed(interaction as unknown as ChatInputCommandInteraction)) return void await interaction.reply({ content: 'DJ permission required.', ephemeral: true });
      const queue = player.nodes.get(interaction.guildId);
      if (interaction.customId === 'np_previous') await queue?.history.previous();
      if (interaction.customId === 'np_pause') queue?.node.isPaused() ? queue.node.resume() : queue?.node.pause();
      if (interaction.customId === 'np_skip') queue?.node.skip();
      if (interaction.customId === 'np_loop') queue?.setRepeatMode(queue.repeatMode === 0 ? 1 : 0);
      if (interaction.customId === 'np_stop') queue?.delete();
      await interaction.reply({ content: 'Player updated.', ephemeral: true });
      broadcast();
    }
  }
});

client.once(Events.ClientReady, async ready => {
  console.log(`Droothe Music connected as ${ready.user.tag}`);
  await player.extractors.loadMulti(DefaultExtractors);
  const rest = new REST({ version: '10' }).setToken(token);
  const bodies = commands.map(command => command.toJSON());
  if (guildId) await rest.put(Routes.applicationGuildCommands(clientId!, guildId), { body: bodies });
  else await rest.put(Routes.applicationCommands(clientId!), { body: bodies });
});

player.events.on('playerStart', (queue, track) => {
  const settings = database.getGuildSettings(queue.guild.id);
  database.recordHistory(queue.guild.id, {
    title: track.title, author: track.author, url: track.url, thumbnail: track.thumbnail ?? '',
    duration: track.durationMS, requestedById: '', requestedByName: 'Requester'
  });
  const channel = queue.metadata as { channel?: { send?: (payload: unknown) => Promise<unknown> } } | undefined;
  void channel?.channel?.send?.({
    embeds: [new EmbedBuilder().setColor(settings.embed_color as `#${string}`).setTitle(track.title).setDescription(`Now playing by ${settings.brand_name}`).setThumbnail(track.thumbnail ?? '')]
  });
  broadcast();
});

player.events.on('playerError', (_queue, error) => {
  console.error('Audio player error:', error.message);
  broadcast();
});

player.events.on('emptyChannel', queue => {
  const settings = database.getGuildSettings(queue.guild.id);
  if (settings.stay_247) return;
});

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) res.status(401).json({ error: 'Authentication required' });
  else next();
}

app.get('/api/me', (req, res) => res.json(req.user ?? null));
app.get('/auth/discord', (_req, res) => {
  if (!clientId) return res.status(500).json({ error: 'CLIENT_ID is not configured' });
  const params = new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, response_type: 'code', scope: 'identify guilds' });
  res.redirect(`https://discord.com/oauth2/authorize?${params}`);
});
app.get('/auth/discord/callback', async (req, res) => {
  if (!clientId || !clientSecret) return res.status(500).send('Discord OAuth credentials are not configured.');
  const code = String(req.query.code ?? '');
  const tokenResponse = await fetch('https://discord.com/api/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'authorization_code', code, redirect_uri: redirectUri })
  });
  if (!tokenResponse.ok) return res.status(401).send('Discord authorization failed.');
  const oauth = await tokenResponse.json() as { access_token: string };
  const headers = { Authorization: `Bearer ${oauth.access_token}` };
  const [identity, guilds] = await Promise.all([
    fetch('https://discord.com/api/users/@me', { headers }).then(r => r.json()) as Promise<{ id: string; username: string }>,
    fetch('https://discord.com/api/users/@me/guilds', { headers }).then(r => r.json()) as Promise<Array<{ id: string; name: string }>>
  ]);
  const membership = guilds.find(g => g.id === guildId) ?? guilds.find(g => client.guilds.cache.has(g.id));
  req.user = { id: identity.id, username: identity.username, guildId: membership?.id };
  res.redirect('/');
});
app.post('/auth/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));

app.get('/api/guilds', (req, res) => {
  res.json([...client.guilds.cache.values()].map(g => ({ id: g.id, name: g.name, icon: g.iconURL() })));
});
app.get('/api/state', (_req, res) => res.json(getAllStates([...client.guilds.cache.keys()])));
app.get('/api/state/:guildId', (req, res) => res.json(getState(req.params.guildId)));

app.post('/api/search', async (req, res) => {
  try { res.json((await search(String(req.body.query ?? ''), 12)).map(serializeTrack)); }
  catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Search failed' }); }
});

app.post('/api/control/:guildId', async (req, res) => {
  const { guildId: guildIdValue } = req.params;
  const queue = player.nodes.get(guildIdValue);
  const { action, value } = req.body as { action: string; value?: string | number };
  try {
    switch (action) {
      case 'pause': queue?.node.pause(); break;
      case 'resume': queue?.node.resume(); break;
      case 'skip': queue?.node.skip(); break;
      case 'previous': await queue?.history.previous(); break;
      case 'stop': queue?.delete(); break;
      case 'shuffle': queue?.tracks.shuffle(); break;
      case 'loop': queue?.setRepeatMode((String(value) === 'track' ? 1 : String(value) === 'queue' ? 2 : 0) as never); break;
      case 'volume': queue?.node.setVolume(Number(value)); break;
      case 'seek': await queue?.node.seek(Number(value)); break;
      case 'filter': await applyFilter(queue, String(value ?? 'off')); break;
      case 'remove': {
        const track = queue?.tracks.at(Number(value));
        if (track) queue?.tracks.remove((candidate) => candidate.url === track.url);
        break;
      }
      case 'jump': {
        const track = queue?.tracks.at(Number(value));
        if (track) queue?.node.jump(track);
        break;
      }
      case 'clear': queue?.clear(); break;
      default: return res.status(400).json({ error: 'Unknown action' });
    }
    broadcast();
    res.json(getState(guildIdValue));
  } catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Control failed' }); }
});

app.post('/api/play/:guildId', async (req, res) => {
  const { guildId: guildIdValue } = req.params;
  const { query, channelId } = req.body as { query: string; channelId?: string };
  try {
    const guild = client.guilds.cache.get(guildIdValue);
    const voiceChannel = channelId ? guild?.channels.cache.get(channelId) : guild?.channels.cache.filter(c => c.isVoiceBased()).first();
    if (!voiceChannel?.isVoiceBased()) return res.status(400).json({ error: 'Choose a voice channel' });
    await player.play(voiceChannel, query, { requestedBy: req.user as never, nodeOptions: { volume: database.getGuildSettings(guildIdValue).default_volume } });
    broadcast();
    res.json(getState(guildIdValue));
  } catch (error) { res.status(400).json({ error: error instanceof Error ? error.message : 'Unable to add track' }); }
});

app.get('/api/channels/:guildId', (req, res) => {
  const guild = client.guilds.cache.get(req.params.guildId);
  res.json(guild ? [...guild.channels.cache.filter(c => c.isVoiceBased()).values()].map(c => ({ id: c.id, name: c.name })) : []);
});

app.get('/api/settings/:guildId', (req, res) => res.json(database.getGuildSettings(req.params.guildId)));
app.put('/api/settings/:guildId', (req, res) => res.json(database.updateGuildSettings(req.params.guildId, req.body)));
app.get('/api/playlists/:guildId', (req, res) => res.json(database.getPlaylists(req.params.guildId)));
app.post('/api/playlists/:guildId', (req, res) => {
  const { name, tracks } = req.body as { name: string; tracks: StoredTrack[] };
  const id = database.savePlaylist(req.params.guildId, name, req.user?.id ?? 'web', req.user?.username ?? 'Dashboard', tracks);
  res.json({ id });
});
app.delete('/api/playlists/:guildId/:name', (req, res) => {
  database.deletePlaylist(req.params.guildId, req.params.name);
  res.json({ ok: true });
});
app.post('/api/playlists/:guildId/:name/load', async (req, res) => {
  const playlist = database.getPlaylists(req.params.guildId).find(p => p.name === req.params.name);
  if (!playlist) return res.status(404).json({ error: 'Playlist not found' });
  const guild = client.guilds.cache.get(req.params.guildId);
  const channel = guild?.channels.cache.filter(c => c.isVoiceBased()).first();
  if (!channel?.isVoiceBased()) return res.status(400).json({ error: 'No voice channel is available' });
  for (const track of playlist.tracks) await player.play(channel, track.url, { requestedBy: req.user as never });
  broadcast();
  res.json(getState(req.params.guildId));
});
app.get('/api/analytics/:guildId', (req, res) => res.json(database.analytics(req.params.guildId)));

const webDist = path.resolve(process.cwd(), '../web/dist');
if (fs.existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get('/{*path}', (_req, res) => res.sendFile(path.join(webDist, 'index.html')));
}

wss.on('connection', socket => {
  socket.send(JSON.stringify({ type: 'state', payload: getAllStates([...client.guilds.cache.keys()]) }));
});

server.listen(port, () => console.log(`Droothe Music listening on port ${port}`));
void client.login(token);
