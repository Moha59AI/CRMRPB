import type { Communication, Profile } from '@/types';

export function isOnoffCall(c: Communication): boolean {
  return c.provider === 'onoff' && (c.type.startsWith('call_') || c.type === 'voicemail');
}

export function onoffAgent(c: Communication, profiles: readonly Profile[] = []): string | null {
  if (!isOnoffCall(c) || !c.user_id) return null;
  const agent = profiles.find(p => p.id === c.user_id && p.workspace_id === c.workspace_id);
  return agent ? [agent.first_name, agent.last_name].filter(Boolean).join(' ') || null : null;
}

export function onoffStatus(c: Communication): string {
  switch (c.status) {
    case 'answered': return 'Décroché';
    case 'missed': return 'Manqué';
    case 'failed': return 'Échec';
    case 'cancelled': return 'Non abouti';
    case 'received': return 'Reçu';
    default: return 'À vérifier';
  }
}

// Onoff may report elapsed seconds even for an unanswered call.
export function displayedDuration(c: Communication): number | null {
  if (isOnoffCall(c) && c.type !== 'voicemail' && (c.type === 'call_missed' || c.status !== 'answered')) {
    return null;
  }
  return c.duration_seconds;
}

export function communicationDetail(c: Communication, profiles?: readonly Profile[]): string | null {
  if (!isOnoffCall(c)) return c.content;
  const seconds = displayedDuration(c);
  const duration = seconds != null && seconds > 0
    ? (seconds >= 60 ? Math.floor(seconds / 60) + ' min ' : '') + seconds % 60 + ' s'
    : null;
  return [c.subject || 'Onoff', onoffAgent(c, profiles), onoffStatus(c), duration, c.content]
    .filter(Boolean).join(' · ');
}
