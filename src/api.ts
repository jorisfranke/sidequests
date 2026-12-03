export interface User {
  id: number;
  name: string;
  username: string;
  profile_image: string | null;
  age?: number | null;
  is_admin?: boolean | number;
  current_streak?: number;
  longest_streak?: number;
  last_active_date?: string | null;
  timezone?: string;
  created_at?: string;
  friendship_status?: 'pending' | 'accepted' | null;
  friendship_requester_id?: number | null;
}

export interface Quest {
  id: number;
  user_id: number;
  title: string;
  description: string | null;
  latitude: number | null;
  longitude: number | null;
  visibility: string;
  max_participants: number;
  starts_at: string;
  expires_at: string;
  status: string;
  participant_count: number;
  creator_name: string;
  creator_username: string;
}

export interface Conversation {
  id: number;
  title: string | null;
  is_group: boolean;
}

export interface Message {
  id: number;
  sender_id: number;
  ciphertext: string;
  created_at: string;
}

let csrfToken = '';

export function setCsrfToken(token: string): void {
  csrfToken = token;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (options.method && options.method !== 'GET') headers.set('X-CSRF-Token', csrfToken);
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers,
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error || 'Aktion fehlgeschlagen');
  return result;
}

export function jsonBody(data: unknown): string {
  return JSON.stringify(data);
}

export function initials(name = ''): string {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
}

export function escapeHtml(value: string | null | undefined): string {
  return (value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char] || char);
}

export function decodeMessage(value: string): string {
  try {
    const bytes = Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return 'Nachricht kann nicht angezeigt werden';
  }
}

export function encodeMessage(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary);
}

export function localDate(value: string): Date {
  return new Date(value.includes('T') ? value : value.replace(' ', 'T'));
}
