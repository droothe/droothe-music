import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export interface GuildSettings {
  guild_id: string;
  dj_role_id: string | null;
  dj_only_mode: number;
  default_volume: number;
  max_volume: number;
  stay_247: number;
  auto_leave_seconds: number;
  allowed_channel_ids_json: string;
  embed_color: string;
  brand_name: string;
}

export interface StoredTrack {
  title: string;
  author: string;
  url: string;
  thumbnail: string;
  duration: number;
  requestedById: string;
  requestedByName: string;
}

export class MusicDatabase {
  readonly db: Database.Database;

  constructor(filename = path.resolve(process.cwd(), 'data/droothe-music.sqlite')) {
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    this.db = new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.initialize();
  }

  private initialize(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        guild_id TEXT PRIMARY KEY,
        dj_role_id TEXT,
        dj_only_mode INTEGER NOT NULL DEFAULT 0,
        default_volume INTEGER NOT NULL DEFAULT 80,
        max_volume INTEGER NOT NULL DEFAULT 150,
        stay_247 INTEGER NOT NULL DEFAULT 0,
        auto_leave_seconds INTEGER NOT NULL DEFAULT 300,
        allowed_channel_ids_json TEXT NOT NULL DEFAULT '[]',
        embed_color TEXT NOT NULL DEFAULT '#2563EB',
        brand_name TEXT NOT NULL DEFAULT 'Droothe Design'
      );
      CREATE TABLE IF NOT EXISTS playlists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_by_id TEXT NOT NULL,
        created_by_name TEXT NOT NULL,
        tracks_json TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(guild_id, name)
      );
      CREATE TABLE IF NOT EXISTS play_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        guild_id TEXT NOT NULL,
        track_title TEXT NOT NULL,
        track_author TEXT NOT NULL,
        track_url TEXT NOT NULL,
        thumbnail_url TEXT,
        duration_ms INTEGER NOT NULL,
        requested_by_id TEXT NOT NULL,
        requested_by_name TEXT NOT NULL,
        played_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);
  }

  getGuildSettings(guildId: string): GuildSettings {
    const existing = this.db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId) as GuildSettings | undefined;
    if (existing) return existing;
    const insert = this.db.prepare(`
      INSERT INTO guild_settings (guild_id) VALUES (?) ON CONFLICT(guild_id) DO NOTHING
    `);
    insert.run(guildId);
    return this.db.prepare('SELECT * FROM guild_settings WHERE guild_id = ?').get(guildId) as GuildSettings;
  }

  updateGuildSettings(guildId: string, patch: Partial<Omit<GuildSettings, 'guild_id'>>): GuildSettings {
    const current = this.getGuildSettings(guildId);
    const next = { ...current, ...patch };
    this.db.prepare(`
      UPDATE guild_settings SET dj_role_id=?, dj_only_mode=?, default_volume=?, max_volume=?,
      stay_247=?, auto_leave_seconds=?, allowed_channel_ids_json=?, embed_color=?, brand_name=?
      WHERE guild_id=?
    `).run(next.dj_role_id, next.dj_only_mode, next.default_volume, next.max_volume, next.stay_247,
      next.auto_leave_seconds, next.allowed_channel_ids_json, next.embed_color, next.brand_name, guildId);
    return this.getGuildSettings(guildId);
  }

  savePlaylist(guildId: string, name: string, creatorId: string, creatorName: string, tracks: StoredTrack[]): number {
    const result = this.db.prepare(`
      INSERT INTO playlists (guild_id,name,created_by_id,created_by_name,tracks_json)
      VALUES (?,?,?,?,?)
      ON CONFLICT(guild_id,name) DO UPDATE SET tracks_json=excluded.tracks_json,
        created_by_id=excluded.created_by_id, created_by_name=excluded.created_by_name
    `).run(guildId, name, creatorId, creatorName, JSON.stringify(tracks));
    return Number(result.lastInsertRowid);
  }

  getPlaylists(guildId: string): Array<{ id: number; name: string; created_by_name: string; tracks: StoredTrack[] }> {
    return (this.db.prepare('SELECT id,name,created_by_name,tracks_json FROM playlists WHERE guild_id=? ORDER BY name').all(guildId) as Array<{ id: number; name: string; created_by_name: string; tracks_json: string }> )
      .map(row => ({ id: row.id, name: row.name, created_by_name: row.created_by_name, tracks: JSON.parse(row.tracks_json) as StoredTrack[] }));
  }

  deletePlaylist(guildId: string, name: string): void {
    this.db.prepare('DELETE FROM playlists WHERE guild_id=? AND name=?').run(guildId, name);
  }

  recordHistory(guildId: string, track: StoredTrack): void {
    this.db.prepare(`
      INSERT INTO play_history (guild_id,track_title,track_author,track_url,thumbnail_url,duration_ms,requested_by_id,requested_by_name)
      VALUES (?,?,?,?,?,?,?,?)
    `).run(guildId, track.title, track.author, track.url, track.thumbnail, track.duration, track.requestedById, track.requestedByName);
  }

  analytics(guildId: string): { topTracks: unknown[]; listeners: unknown[] } {
    const topTracks = this.db.prepare(`
      SELECT track_title AS title, track_author AS author, COUNT(*) AS plays
      FROM play_history WHERE guild_id=? GROUP BY track_title,track_author ORDER BY plays DESC LIMIT 10
    `).all(guildId);
    const listeners = this.db.prepare(`
      SELECT requested_by_name AS name, requested_by_id AS id, COUNT(*) AS requests
      FROM play_history WHERE guild_id=? GROUP BY requested_by_id,requested_by_name ORDER BY requests DESC LIMIT 10
    `).all(guildId);
    return { topTracks, listeners };
  }
}
