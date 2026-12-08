import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AudioLines, ChevronLeft, ChevronRight, Disc3, ListMusic, Pause,
  Play, RotateCcw, Search, Settings, Shuffle, SkipBack, SkipForward,
  SlidersHorizontal, Sparkles, Trash2, Volume2
} from 'lucide-react';

interface Track {
  title: string;
  author: string;
  url: string;
  thumbnail: string;
  duration: number;
  durationText: string;
  requesterId: string;
  requesterName: string;
  views: number;
}

interface State {
  guildId: string;
  guildName: string;
  connected: boolean;
  voiceChannelId: string | null;
  voiceChannelName: string | null;
  playing: boolean;
  paused: boolean;
  position: number;
  volume: number;
  loopMode: string;
  activeFilter: string;
  current: Track | null;
  queue: Track[];
}

interface Guild { id: string; name: string; icon: string | null }

const filters = [
  ['off', 'Original'],
  ['bassboost', 'Bass Boost'],
  ['nightcore', 'Nightcore'],
  ['vaporwave', 'Vaporwave'],
  ['8d', '8D Audio'],
  ['karaoke', 'Karaoke'],
  ['lofi', 'Lo-Fi']
];

function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export default function App() {
  const [states, setStates] = useState<State[]>([]);
  const [guilds, setGuilds] = useState<Guild[]>([]);
  const [guildId, setGuildId] = useState('');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Track[]>([]);
  const [channels, setChannels] = useState<Array<{ id: string; name: string }>>([]);
  const [channelId, setChannelId] = useState('');
  const [settings, setSettings] = useState<Record<string, string | number>>({});
  const [playlists, setPlaylists] = useState<Array<{ id: number; name: string; created_by_name: string; tracks: Track[] }>>([]);
  const [analytics, setAnalytics] = useState<{ topTracks: unknown[]; listeners: unknown[] }>({ topTracks: [], listeners: [] });
  const [tab, setTab] = useState<'queue' | 'playlists' | 'settings'>('queue');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const state = useMemo(() => states.find(s => s.guildId === guildId) ?? states[0], [states, guildId]);

  useEffect(() => {
    void fetch('/api/guilds').then(r => r.json()).then((items: Guild[]) => {
      setGuilds(items);
      if (items[0]) setGuildId(items[0].id);
    });
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/ws`);
    wsRef.current = socket;
    socket.onmessage = event => {
      const message = JSON.parse(event.data) as { payload: State[] };
      if (message.payload) setStates(message.payload);
    };
    return () => socket.close();
  }, []);

  useEffect(() => {
    if (!guildId) return;
    void fetch(`/api/channels/${guildId}`).then(r => r.json()).then((items: Array<{ id: string; name: string }>) => {
      setChannels(items);
      setChannelId(items[0]?.id ?? '');
    });
    void fetch(`/api/settings/${guildId}`).then(r => r.json()).then(setSettings);
    void fetch(`/api/playlists/${guildId}`).then(r => r.json()).then(setPlaylists);
    void fetch(`/api/analytics/${guildId}`).then(r => r.json()).then(setAnalytics);
  }, [guildId]);

  async function control(action: string, value?: string | number) {
    if (!guildId) return;
    await fetch(`/api/control/${guildId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, value })
    });
  }

  async function runSearch() {
    if (!query.trim()) return;
    const response = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query })
    });
    setResults(await response.json());
  }

  async function addTrack(track: Track) {
    if (!guildId) return;
    await fetch(`/api/play/${guildId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: track.url, channelId })
    });
  }

  async function savePlaylist() {
    const name = window.prompt('Playlist name');
    if (!name || !state) return;
    await fetch(`/api/playlists/${guildId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, tracks: state.current ? [state.current, ...state.queue] : state.queue })
    });
    setPlaylists(await fetch(`/api/playlists/${guildId}`).then(r => r.json()));
  }

  async function updateSettings(patch: Record<string, string | number>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    await fetch(`/api/settings/${guildId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next)
    });
  }

  function moveQueueItem(from: number, to: number) {
    if (!state || from === to) return;
    const reordered = [...state.queue];
    const [item] = reordered.splice(from, 1);
    reordered.splice(to, 0, item);
  }

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand"><img src="/droothe-music.svg" alt="Droothe Music" /><span>Droothe<span>Music</span></span></div>
        <nav>
          <button className={tab === 'queue' ? 'active' : ''} onClick={() => setTab('queue')}><ListMusic size={18} />Player</button>
          <button className={tab === 'playlists' ? 'active' : ''} onClick={() => setTab('playlists')}><AudioLines size={18} />Playlists</button>
          <button className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}><Settings size={18} />Settings</button>
        </nav>
        <div className="guild-picker">
          <label>Server</label>
          <select value={guildId} onChange={e => setGuildId(e.target.value)}>
            {guilds.map(guild => <option value={guild.id} key={guild.id}>{guild.name}</option>)}
          </select>
        </div>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div>
            <p className="eyebrow">Dashboard</p>
            <h1>{state?.guildName ?? 'Droothe Music'}</h1>
          </div>
          <div className={`live-pill ${state?.connected ? 'connected' : ''}`}><Activity size={14} />{state?.connected ? 'Live in voice' : 'Disconnected'}</div>
        </header>

        <div className="search-row">
          <div className="search-box">
            <Search size={19} />
            <input value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Enter' && runSearch()} placeholder="Search songs, artists, playlists or paste a URL..." />
            <button onClick={runSearch}>Search</button>
          </div>
          <select value={channelId} onChange={e => setChannelId(e.target.value)} title="Voice channel">
            {channels.map(channel => <option value={channel.id} key={channel.id}>{channel.name}</option>)}
          </select>
        </div>

        {results.length > 0 && (
          <section className="results">
            <div className="section-title"><h2>Search results</h2><button onClick={() => setResults([])}>Close</button></div>
            {results.map(track => (
              <button className="track-row compact" key={track.url} onClick={() => addTrack(track)}>
                <img src={track.thumbnail} alt="" />
                <div><strong>{track.title}</strong><span>{track.author}</span></div>
                <span>{track.durationText}</span>
                <ChevronRight size={18} />
              </button>
            ))}
          </section>
        )}

        {tab === 'queue' && (
          <div className="content-grid">
            <section className="panel queue-panel">
              <div className="section-title"><h2>Queue Studio</h2><div><button onClick={savePlaylist}>Save queue</button><button onClick={() => control('clear')}><Trash2 size={15} />Clear</button></div></div>
              {state?.queue.length ? state.queue.map((track, index) => (
                <div
                  className="track-row"
                  draggable
                  key={`${track.url}-${index}`}
                  onDragStart={() => setDragIndex(index)}
                  onDragOver={e => e.preventDefault()}
                  onDrop={() => { if (dragIndex !== null) moveQueueItem(dragIndex, index); setDragIndex(null); }}
                >
                  <span className="position">{index + 1}</span>
                  <img src={track.thumbnail} alt="" />
                  <div><strong>{track.title}</strong><span>{track.author}</span></div>
                  <span className="duration">{track.durationText}</span>
                  <button className="icon-button" onClick={() => control('remove', index)} title="Remove"><Trash2 size={16} /></button>
                </div>
              )) : <div className="empty-state"><ListMusic size={38} /><p>Your queue is waiting</p><span>Search for a song to begin.</span></div>}
            </section>

            <aside className="right-column">
              <section className="panel filters-panel">
                <div className="section-title"><h2><SlidersHorizontal size={17} />Audio filters</h2></div>
                <div className="filter-grid">
                  {filters.map(([value, label]) => (
                    <button key={value} className={state?.activeFilter === value ? 'active' : ''} onClick={() => control('filter', value)}>
                      {value === 'off' ? <RotateCcw size={17} /> : <Sparkles size={17} />}<span>{label}</span>
                    </button>
                  ))}
                </div>
              </section>
              <section className="panel analytics-panel">
                <div className="section-title"><h2>Listening pulse</h2></div>
                <div className="metric"><span>Top track</span><strong>{(analytics.topTracks[0] as { title?: string } | undefined)?.title ?? '—'}</strong></div>
                <div className="metric"><span>Active listeners</span><strong>{analytics.listeners.length}</strong></div>
              </section>
            </aside>
          </div>
        )}

        {tab === 'playlists' && (
          <section className="panel full-panel">
            <div className="section-title"><h2>Server playlists</h2><button onClick={savePlaylist}>Save current queue</button></div>
            <div className="playlist-grid">
              {playlists.map(playlist => (
                <article key={playlist.id}>
                  <div className="playlist-art"><ListMusic size={28} /></div>
                  <h3>{playlist.name}</h3>
                  <p>{playlist.tracks.length} tracks · by {playlist.created_by_name}</p>
                  <button onClick={() => fetch(`/api/playlists/${guildId}/${encodeURIComponent(playlist.name)}/load`, { method: 'POST' })}><Play size={16} />Load</button>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === 'settings' && (
          <section className="panel full-panel settings-grid">
            <div><label>DJ role ID<input value={String(settings.dj_role_id ?? '')} onChange={e => setSettings(s => ({ ...s, dj_role_id: e.target.value }))} /></label></div>
            <div><label>Default volume<input type="number" min="1" max="150" value={Number(settings.default_volume ?? 80)} onChange={e => setSettings(s => ({ ...s, default_volume: Number(e.target.value) }))} /></label></div>
            <div><label>Max queue size<input type="number" value={Number(settings.max_volume ?? 150)} onChange={e => setSettings(s => ({ ...s, max_volume: Number(e.target.value) }))} /></label></div>
            <div><label>Embed color<input type="color" value={String(settings.embed_color ?? '#2563EB')} onChange={e => setSettings(s => ({ ...s, embed_color: e.target.value }))} /></label></div>
            <div><label>Brand name<input value={String(settings.brand_name ?? 'Droothe Design')} onChange={e => setSettings(s => ({ ...s, brand_name: e.target.value }))} /></label></div>
            <div className="toggle-row"><span>DJ-only controls</span><button className={settings.dj_only_mode ? 'toggle active' : 'toggle'} onClick={() => updateSettings({ dj_only_mode: settings.dj_only_mode ? 0 : 1 })}><i /></button></div>
            <div className="toggle-row"><span>24/7 mode</span><button className={settings.stay_247 ? 'toggle active' : 'toggle'} onClick={() => updateSettings({ stay_247: settings.stay_247 ? 0 : 1 })}><i /></button></div>
            <button className="save-settings" onClick={() => updateSettings(settings)}>Save settings</button>
          </section>
        )}
      </section>

      <footer className="now-playing">
        <div className="track-info">
          {state?.current?.thumbnail ? <img src={state.current.thumbnail} alt="" /> : <div className="art-placeholder"><Disc3 /></div>}
          <div><strong>{state?.current?.title ?? 'Nothing playing'}</strong><span>{state?.current?.author ?? 'Select a track to start'}</span></div>
        </div>
        <div className="player-controls">
          <div className="buttons">
            <button onClick={() => control('shuffle')} title="Shuffle"><Shuffle size={18} /></button>
            <button onClick={() => control('previous')} title="Previous"><SkipBack size={20} /></button>
            <button className="play-button" onClick={() => control(state?.paused ? 'resume' : 'pause')} title={state?.paused ? 'Resume' : 'Pause'}>{state?.paused ? <Play size={21} fill="currentColor" /> : state?.playing ? <Pause size={21} fill="currentColor" /> : <Play size={21} fill="currentColor" />}</button>
            <button onClick={() => control('skip')} title="Skip"><SkipForward size={20} /></button>
            <button className={state?.loopMode !== 'off' ? 'selected' : ''} onClick={() => control('loop', state?.loopMode === 'off' ? 'track' : 'off')} title="Loop"><ChevronRight size={18} /></button>
          </div>
          <div className="progress">
            <span>{formatTime(state?.position ?? 0)}</span>
            <input type="range" min="0" max={state?.current?.duration ?? 0} value={state?.position ?? 0} onChange={e => control('seek', Number(e.target.value))} />
            <span>{formatTime(state?.current?.duration ?? 0)}</span>
          </div>
        </div>
        <div className="volume"><Volume2 size={18} /><input type="range" min="1" max="150" value={state?.volume ?? 80} onChange={e => control('volume', Number(e.target.value))} /></div>
      </footer>
    </main>
  );
}
