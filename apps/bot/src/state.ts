import type { GuildQueue, Track } from 'discord-player';

export interface StateTrack {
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

export interface PlayerState {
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
  current: StateTrack | null;
  queue: StateTrack[];
}

export function serializeTrack(track: Track): StateTrack {
  const metadata = track.requestedBy as unknown as { id?: string; username?: string } | undefined;
  return {
    title: track.title,
    author: track.author,
    url: track.url,
    thumbnail: track.thumbnail ?? '',
    duration: track.durationMS,
    durationText: track.duration,
    requesterId: metadata?.id ?? '',
    requesterName: metadata?.username ?? 'Dashboard',
    views: track.views
  };
}

export function queueLoopMode(queue: GuildQueue): string {
  const mode = queue.repeatMode;
  if (mode === 0) return 'off';
  if (mode === 1) return 'track';
  if (mode === 2) return 'queue';
  return 'autoplay';
}
