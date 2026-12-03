import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import {
  api, decodeMessage, encodeMessage, initials, jsonBody, localDate, setCsrfToken,
  type Conversation, type Message, type Quest, type User,
} from './api';

type View = 'chat' | 'map' | 'region' | 'profile';
type AuthMode = 'login' | 'register';
type Toast = (message: string) => void;

interface Friendship extends User {
  status: 'pending' | 'accepted';
  requester_id: number;
}

interface LocationUser extends User {
  latitude: number;
  longitude: number;
}

interface AdminOverview {
  users: User[];
  settings: { setting_key: string; setting_value: string }[];
  counts: { users: number; quests: number; messages: number };
}

function ToastMessage({ message }: { message: string }) {
  return <div className="toast">{message}</div>;
}

function AuthScreen({ onLogin, toast }: { onLogin: (user: User) => void; toast: Toast }) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setBusy(true);
    const data = new FormData(event.currentTarget);
    const payload: Record<string, string> = {
      username: String(data.get('username') || ''),
      password: String(data.get('password') || ''),
    };
    if (mode === 'register') payload.name = String(data.get('name') || '');
    try {
      await api(`/api/auth/${mode}`, { method: 'POST', body: jsonBody(payload) });
      const { user } = await api<{ user: User }>('/api/users/me');
      onLogin(user);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Anmeldung fehlgeschlagen';
      setError(message);
      toast(message);
    } finally {
      setBusy(false);
    }
  }

  const registering = mode === 'register';
  return (
    <section className="auth-screen">
      <div className="auth-brand"><div className="brand-mark"><span>S</span></div><strong>SIDEQUEST</strong></div>
      <div className="auth-card">
        <div className="auth-tabs">
          <button type="button" className={`auth-tab ${!registering ? 'active' : ''}`} onClick={() => setMode('login')}>Anmelden</button>
          <button type="button" className={`auth-tab ${registering ? 'active' : ''}`} onClick={() => setMode('register')}>Registrieren</button>
        </div>
        <h1>{registering ? 'Direkt loslegen' : 'Willkommen zurück'}</h1>
        <p className="muted">{registering ? 'Dein nächstes Abenteuer wartet.' : 'Wieder rausgehen. Gemeinsam.'}</p>
        <form onSubmit={submit}>
          {registering && <label className="field">Name<input name="name" autoComplete="name" minLength={2} required /></label>}
          <label className="field">Benutzername<input name="username" autoComplete="username" required /></label>
          <label className="field">Passwort<input name="password" type="password" autoComplete={registering ? 'new-password' : 'current-password'} minLength={8} required /></label>
          <button className="primary-button" type="submit" disabled={busy}>{busy ? 'Einen Moment …' : registering ? 'Konto erstellen' : 'Anmelden'}</button>
        </form>
        {error && <p className="error-text">{error}</p>}
      </div>
      <p className="auth-slogan">Real Life. <span>Together.</span></p>
    </section>
  );
}

function Modal({ title, eyebrow, onClose, children, className = '' }: {
  title: string; eyebrow: string; onClose: () => void; children: React.ReactNode; className?: string;
}) {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div className={`modal-backdrop ${className}`} role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section className="friends-modal modal-content" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head friends-modal-head">
          <div><p className="eyebrow">{eyebrow}</p><h2>{title}</h2></div>
          <button type="button" className="icon-button" aria-label="Schließen" onClick={onClose}>×</button>
        </div>
        {children}
      </section>
    </div>
  );
}

function FriendDirectory({ user, toast, onClose }: { user: User; toast: Toast; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<User[]>([]);
  const [loading, setLoading] = useState(false);

  const search = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const suffix = term.trim() ? `?q=${encodeURIComponent(term.trim())}` : '';
      const data = await api<{ users: User[] }>(`/api/users/search${suffix}`);
      setPeople(data.users);
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Accounts konnten nicht geladen werden');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void search(''); }, [search]);
  useEffect(() => {
    const timer = window.setTimeout(() => { if (query.trim()) void search(query); else void search(''); }, 220);
    return () => window.clearTimeout(timer);
  }, [query, search]);

  async function performAction(person: User, action: 'request' | 'accept') {
    try {
      await api(action === 'accept' ? '/api/friends/accept' : '/api/friends/request', {
        method: 'POST', body: jsonBody({ user_id: person.id }),
      });
      toast(action === 'accept' ? 'Freundschaft angenommen' : `Anfrage an @${person.username} gesendet`);
      await search(query);
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Aktion fehlgeschlagen');
    }
  }

  return (
    <Modal title="Freunde finden" eyebrow="COMMUNITY" onClose={onClose}>
      <label className="field friend-search">
        <input type="search" autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name oder Benutzername suchen" />
      </label>
      <div className="friend-directory">
        {loading && <div className="empty-state">Accounts werden geladen …</div>}
        {!loading && people.length === 0 && <div className="empty-state"><strong>Keine Accounts gefunden</strong><p>Probiere einen anderen Namen.</p></div>}
        {!loading && people.map((person) => {
          const status = person.friendship_status;
          const received = status === 'pending' && Number(person.friendship_requester_id) !== user.id;
          let action = <button className="friend-action add" onClick={() => performAction(person, 'request')}>Anfrage senden</button>;
          if (status === 'accepted') action = <button className="friend-action" disabled>Bereits befreundet</button>;
          else if (status === 'pending' && !received) action = <button className="friend-action" disabled>Anfrage gesendet</button>;
          else if (received) action = <button className="friend-action accept" onClick={() => performAction(person, 'accept')}>Annehmen</button>;
          return (
            <div className="friend-row" key={person.id}>
              <div className="friend-row-avatar">{initials(person.name)}</div>
              <div className="friend-row-meta"><strong>{person.name}</strong><small>@{person.username}</small></div>
              {action}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

function AdminPanel({ user, toast, onClose }: { user: User; toast: Toast; onClose: () => void }) {
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [name, setName] = useState('SIDEQUEST');
  const [registrations, setRegistrations] = useState('true');

  const load = useCallback(async () => {
    try {
      const data = await api<AdminOverview>('/api/admin/overview');
      setOverview(data);
      const settings = Object.fromEntries(data.settings.map((item) => [item.setting_key, item.setting_value]));
      setName(settings.app_name || 'SIDEQUEST');
      setRegistrations(settings.registration_enabled || 'true');
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Admin-Bereich nicht erreichbar');
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  async function saveSettings(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/api/admin/settings', { method: 'PATCH', body: jsonBody({ app_name: name, registration_enabled: registrations }) });
      toast('Einstellungen gespeichert');
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Speichern fehlgeschlagen');
    }
  }

  async function changeAdmin(target: User, promote: boolean) {
    try {
      await api(`/api/admin/users/${target.id}`, { method: 'PATCH', body: jsonBody({ is_admin: promote }) });
      await load();
      toast('Administratorrechte aktualisiert');
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Account konnte nicht aktualisiert werden');
    }
  }

  async function deleteUser(target: User) {
    if (!window.confirm(`Account @${target.username} wirklich löschen?`)) return;
    try {
      await api(`/api/admin/users/${target.id}`, { method: 'DELETE' });
      await load();
      toast('Account gelöscht');
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Account konnte nicht gelöscht werden');
    }
  }

  return (
    <Modal title="Systemverwaltung" eyebrow="ADMIN" onClose={onClose} className="admin-dialog">
      {overview ? <>
        <div className="admin-counts">
          <Metric label="Accounts" value={overview.counts.users} />
          <Metric label="Sidequests" value={overview.counts.quests} />
          <Metric label="Nachrichten" value={overview.counts.messages} />
        </div>
        <form className="admin-settings" onSubmit={saveSettings}>
          <label className="field">App-Name<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="field">Registrierung
            <select value={registrations} onChange={(event) => setRegistrations(event.target.value)}>
              <option value="true">Aktiviert</option><option value="false">Deaktiviert</option>
            </select>
          </label>
          <button className="primary-button" type="submit">Einstellungen speichern</button>
        </form>
        <h3>Accounts</h3>
        <div className="friend-directory">
          {overview.users.map((account) => (
            <div className="friend-row" key={account.id}>
              <div className="friend-row-avatar">{initials(account.name)}</div>
              <div className="friend-row-meta"><strong>{account.name}{account.is_admin ? ' · Admin' : ''}</strong><small>@{account.username}</small></div>
              {account.id !== user.id && <div className="admin-user-actions">
                <button onClick={() => void changeAdmin(account, !account.is_admin)}>{account.is_admin ? 'Admin entfernen' : 'Admin machen'}</button>
                <button className="danger" onClick={() => void deleteUser(account)}>Löschen</button>
              </div>}
            </div>
          ))}
        </div>
      </> : <div className="empty-state">Admin-Daten werden geladen …</div>}
    </Modal>
  );
}

function Metric({ label, value }: { label: string; value: number }) {
  return <div className="admin-count"><strong>{value}</strong><span>{label}</span></div>;
}

function QuestComposer({ onClose, onCreated, toast }: { onClose: () => void; onCreated: () => void; toast: Toast }) {
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const start = String(values.get('starts_at') || '').replace('T', ' ') + ':00';
    const expiry = String(values.get('expires_at') || '').replace('T', ' ') + ':00';
    setBusy(true);
    try {
      await api('/api/quests', {
        method: 'POST',
        body: jsonBody({
          title: values.get('title'),
          description: values.get('description'),
          starts_at: start,
          expires_at: expiry,
          max_participants: Number(values.get('max_participants')),
          visibility: values.get('visibility'),
        }),
      });
      toast('Sidequest veröffentlicht');
      onCreated();
      onClose();
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Sidequest konnte nicht erstellt werden');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Sidequest erstellen" eyebrow="NEUE AKTION" onClose={onClose}>
      <form onSubmit={submit}>
        <label className="field">Titel<input name="title" maxLength={120} required /></label>
        <label className="field">Beschreibung<textarea name="description" rows={3} /></label>
        <div className="field-grid">
          <label className="field">Start<input name="starts_at" type="datetime-local" required /></label>
          <label className="field">Ablauf<input name="expires_at" type="datetime-local" required /></label>
        </div>
        <label className="field">Maximale Teilnehmerzahl<input name="max_participants" type="number" min={2} max={100} defaultValue={10} /></label>
        <label className="field">Sichtbarkeit<select name="visibility"><option value="public">Öffentlich</option><option value="friends">Nur Freunde</option></select></label>
        <button className="primary-button" disabled={busy} type="submit">{busy ? 'Wird veröffentlicht …' : 'Sidequest veröffentlichen'}</button>
      </form>
    </Modal>
  );
}

function MapPanel({ active, toast }: { active: boolean; toast: Toast }) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markerRefs = useRef<Marker[]>([]);
  const [mapReady, setMapReady] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [friends, setFriends] = useState<LocationUser[]>([]);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [ownLocation, setOwnLocation] = useState<[number, number] | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [friendData, questData] = await Promise.all([
        api<{ friends: LocationUser[] }>('/api/map/friends'),
        api<{ quests: Quest[] }>('/api/quests'),
      ]);
      setFriends(friendData.friends);
      setQuests(questData.quests);
    } catch (reason) {
      toast(reason instanceof Error ? reason.message : 'Karte konnte nicht geladen werden');
    }
  }, [toast]);

  useEffect(() => { if (active) void refresh(); }, [active, refresh]);

  useEffect(() => {
    if (!active || !container.current || mapRef.current) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    void import('maplibre-gl').then(({ default: maplibregl }) => {
      if (cancelled || !container.current) return;
      map = new maplibregl.Map({
        container: container.current,
        style: 'https://tiles.openfreemap.org/styles/bright',
        center: [13.405, 52.52],
        zoom: 11,
      });
      mapRef.current = map;
      setMapReady(true);
    }).catch(() => toast('Kartenbibliothek konnte nicht geladen werden'));
    return () => {
      cancelled = true;
      map?.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, [active]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    let cancelled = false;
    void import('maplibre-gl').then(({ default: maplibregl }) => {
      if (cancelled) return;
      markerRefs.current.forEach((marker) => marker.remove());
      markerRefs.current = [];
      const markers = [...friends.map((person) => ({
        coords: [person.longitude, person.latitude] as [number, number],
        label: initials(person.name),
        className: 'map-pin',
      })), ...quests.filter((quest) => quest.latitude !== null && quest.longitude !== null).map((quest) => ({
        coords: [Number(quest.longitude), Number(quest.latitude)] as [number, number],
        label: 'Q',
        className: 'map-pin quest-map-pin',
      }))];
      markers.forEach((item) => {
        const element = document.createElement('div');
        element.className = item.className;
        const inner = document.createElement('span');
        inner.textContent = item.label;
        element.append(inner);
        markerRefs.current.push(new maplibregl.Marker({ element }).setLngLat(item.coords).addTo(map));
      });
      if (ownLocation) markerRefs.current.push(new maplibregl.Marker({ color: '#c5ff6b' }).setLngLat(ownLocation).addTo(map));
    }).catch(() => toast('Kartenmarker konnten nicht geladen werden'));
    return () => { cancelled = true; };
  }, [friends, quests, ownLocation, mapReady, toast]);

  async function toggleSharing() {
    if (sharing) {
      try {
        await api('/api/map/location', { method: 'POST', body: jsonBody({ enabled: false }) });
        setSharing(false);
        setOwnLocation(null);
        toast('Standortfreigabe deaktiviert');
      } catch (reason) {
        toast(reason instanceof Error ? reason.message : 'Standortfreigabe konnte nicht geändert werden');
      }
      return;
    }
    if (!navigator.geolocation) { toast('Standortdienste werden nicht unterstützt'); return; }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const position: [number, number] = [coords.longitude, coords.latitude];
      try {
        await api('/api/map/location', {
          method: 'POST',
          body: jsonBody({
            enabled: true,
            latitude: coords.latitude,
            longitude: coords.longitude,
            expires_at: new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' '),
          }),
        });
        setOwnLocation(position);
        setSharing(true);
        mapRef.current?.flyTo({ center: position, zoom: 13 });
        toast('Standort wird eine Stunde geteilt');
      } catch (reason) {
        toast(reason instanceof Error ? reason.message : 'Standort konnte nicht geteilt werden');
      }
    }, () => toast('Standortzugriff wurde verweigert'), { enableHighAccuracy: true, timeout: 10000 });
  }

  return (
    <div className="map">
      <div ref={container} className="maplibre-container" />
      <div className="map-toolbar">
        <button className={`location-toggle ${sharing ? 'on' : ''}`} onClick={() => void toggleSharing()}>
          <span className="status-dot" />{sharing ? 'Standortfreigabe beenden' : 'Standort teilen'}
        </button>
      </div>
      <div className="map-status">{sharing ? 'Standort wird eine Stunde geteilt' : 'Standortfreigabe ist deaktiviert'}</div>
    </div>
  );
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [view, setView] = useState<View>('region');
  const [authReady, setAuthReady] = useState(false);
  const [toastMessage, setToastMessage] = useState('');
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);
  const [composerOpen, setComposerOpen] = useState(false);
  const [quests, setQuests] = useState<Quest[]>([]);
  const [questFilter, setQuestFilter] = useState('all');
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [friendships, setFriendships] = useState<Friendship[]>([]);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [conversationTitle, setConversationTitle] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [profileName, setProfileName] = useState('');
  const [profileAge, setProfileAge] = useState('');
  const [profileTimezone, setProfileTimezone] = useState('Europe/Berlin');

  const notify = useCallback((message: string) => {
    setToastMessage(message);
    window.setTimeout(() => setToastMessage(''), 2600);
  }, []);

  const loadQuests = useCallback(async () => {
    try {
      const data = await api<{ quests: Quest[] }>('/api/quests');
      setQuests(data.quests);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Sidequests konnten nicht geladen werden');
    }
  }, [notify]);

  const loadChats = useCallback(async () => {
    try {
      const [chatData, friendData] = await Promise.all([
        api<{ conversations: Conversation[] }>('/api/conversations'),
        api<{ friends: Friendship[] }>('/api/friends'),
      ]);
      setConversations(chatData.conversations);
      setFriendships(friendData.friends);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Chats konnten nicht geladen werden');
    }
  }, [notify]);

  const loadMessages = useCallback(async (id: number) => {
    try {
      const data = await api<{ messages: Message[] }>(`/api/conversations/${id}/messages`);
      setMessages(data.messages);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Nachrichten konnten nicht geladen werden');
    }
  }, [notify]);

  const setLoggedInUser = useCallback((nextUser: User) => {
    setUser(nextUser);
    setView('region');
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const { csrf } = await api<{ csrf: string }>('/api/csrf');
        setCsrfToken(csrf);
        const { user: me } = await api<{ user: User }>('/api/users/me');
        if (active) setUser(me);
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setAuthReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!user) return;
    setProfileName(user.name);
    setProfileAge(user.age ? String(user.age) : '');
    setProfileTimezone(user.timezone || 'Europe/Berlin');
  }, [user]);

  useEffect(() => {
    if (!user) return;
    if (view === 'region') void loadQuests();
    if (view === 'chat') void loadChats();
  }, [user, view, loadChats, loadQuests]);

  useEffect(() => {
    if (!conversationId) return;
    void loadMessages(conversationId);
    const timer = window.setInterval(() => { void loadMessages(conversationId); }, 5000);
    return () => window.clearInterval(timer);
  }, [conversationId, loadMessages]);

  const incomingRequests = useMemo(
    () => friendships.filter((friend) => friend.status === 'pending' && friend.requester_id !== user?.id),
    [friendships, user?.id],
  );

  if (!authReady) return <div className="auth-screen"><div className="auth-brand"><div className="brand-mark"><span>S</span></div><strong>SIDEQUEST</strong></div></div>;
  if (!user) return <><AuthScreen onLogin={setLoggedInUser} toast={notify} />{toastMessage && <ToastMessage message={toastMessage} />}</>;

  async function logout() {
    try {
      await api('/api/auth/logout', { method: 'POST', body: jsonBody({}) });
      setUser(null);
      setConversationId(null);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Logout fehlgeschlagen');
    }
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    try {
      await api('/api/users/me', {
        method: 'PATCH',
        body: jsonBody({ name: profileName, age: profileAge, timezone: profileTimezone }),
      });
      const data = await api<{ user: User }>('/api/users/me');
      setUser(data.user);
      notify('Profil gespeichert');
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Profil konnte nicht gespeichert werden');
    }
  }

  async function acceptRequest(request: Friendship) {
    try {
      await api('/api/friends/accept', { method: 'POST', body: jsonBody({ user_id: request.id }) });
      await loadChats();
      notify('Freundschaft angenommen');
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Anfrage konnte nicht angenommen werden');
    }
  }

  async function startChat() {
    const search = window.prompt('Benutzername oder Name');
    if (!search?.trim()) return;
    try {
      const found = await api<{ users: User[] }>(`/api/users/search?q=${encodeURIComponent(search.trim())}`);
      if (!found.users.length) { notify('Keine Person gefunden'); return; }
      const person = found.users[0];
      const data = await api<{ id: number }>('/api/conversations', {
        method: 'POST',
        body: jsonBody({ member_ids: [person.id] }),
      });
      setConversationTitle(person.name);
      setConversationId(data.id);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Chat konnte nicht erstellt werden');
    }
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!conversationId) return;
    const form = event.currentTarget;
    const input = form.elements.namedItem('message') as HTMLInputElement;
    const text = input.value.trim();
    if (!text) return;
    try {
      await api(`/api/conversations/${conversationId}/messages`, {
        method: 'POST', body: jsonBody({ ciphertext: encodeMessage(text), nonce: '' }),
      });
      input.value = '';
      await loadMessages(conversationId);
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Nachricht konnte nicht gesendet werden');
    }
  }

  async function questAction(quest: Quest, action: 'join' | 'end' | 'details') {
    try {
      if (action === 'join') {
        await api(`/api/quests/${quest.id}/join`, { method: 'POST', body: jsonBody({}) });
        notify('Du bist dabei');
        await loadQuests();
      } else if (action === 'end') {
        await api(`/api/quests/${quest.id}`, { method: 'DELETE' });
        notify('Sidequest beendet');
        await loadQuests();
      } else {
        const data = await api<{ quest: Quest & { participants: User[] } }>(`/api/quests/${quest.id}`);
        const people = data.quest.participants.map((person) => `@${person.username}`).join(', ') || 'Noch niemand';
        notify(`${data.quest.participant_count} Teilnehmer: ${people}`);
      }
    } catch (reason) {
      notify(reason instanceof Error ? reason.message : 'Aktion fehlgeschlagen');
    }
  }

  const filteredQuests = quests.filter((quest) => {
    const starts = localDate(quest.starts_at);
    if (questFilter === 'now') return starts.getTime() <= Date.now();
    if (questFilter === 'today') return starts.toDateString() === new Date().toDateString();
    return true;
  });

  return (
    <div className="shell">
      <header className="topbar">
        <button className="brand-lockup" onClick={() => setView('region')} aria-label="SIDEQUEST Region">
          <div className="brand-mark small"><span>S</span></div><strong>SIDEQUEST</strong>
        </button>
        <button className="avatar-button" onClick={() => setView('profile')} aria-label="Profil">{initials(user.name)}</button>
      </header>
      <main>
        {view === 'chat' && <section className="view">
          <div className="view-heading">
            <div><p className="eyebrow">DEINE KREISE</p><h1>Chats</h1></div>
            <button className="icon-button" onClick={() => void startChat()} aria-label="Neuer Chat">+</button>
          </div>
          <div className="chat-friends-bar">
            <button className="chat-action-button" onClick={() => setFriendsOpen(true)}>
              <span className="chat-action-icon">+</span><span><strong>Freunde hinzufügen</strong><small>Alle Accounts ansehen</small></span>
            </button>
            <button className="chat-action-button" onClick={() => document.getElementById('incoming-requests')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>
              <span className="chat-action-icon request-icon">!</span>
              <span><strong>Anfragen</strong><small>{incomingRequests.length ? `${incomingRequests.length} offen` : 'Keine offenen Anfragen'}</small></span>
            </button>
          </div>
          <div id="incoming-requests" className="incoming-requests">
            {incomingRequests.map((request) => <div className="incoming-request" key={request.id}>
              <div className="friend-row-avatar">{initials(request.name)}</div>
              <div className="incoming-request-meta"><strong>{request.name}</strong><small>@{request.username}</small></div>
              <button onClick={() => void acceptRequest(request)}>Annehmen</button>
            </div>)}
          </div>
          {!conversations.length && <div className="empty-state"><strong>Noch keine Chats</strong><p>Freunde hinzufügen und gemeinsam etwas planen.</p></div>}
          <div className="conversation-list">
            {conversations.map((conversation) => <button className="conversation" key={conversation.id} onClick={() => {
              setConversationTitle(conversation.title || 'Direktchat');
              setConversationId(conversation.id);
            }}>
              <div className="conversation-avatar">{initials(conversation.title || 'Chat')}</div>
              <div className="conversation-meta"><strong>{conversation.title || 'Direktchat'}</strong><small>Chat öffnen</small></div>
            </button>)}
          </div>
          {conversationId !== null && <div className="chat-panel">
            <div className="chat-header"><button className="icon-button" onClick={() => setConversationId(null)}>‹</button><div><strong>{conversationTitle}</strong><small>Direktnachricht</small></div></div>
            <div className="messages">{messages.map((message) => <div className={`bubble ${message.sender_id === user.id ? 'mine' : ''}`} key={message.id}>
              <span>{decodeMessage(message.ciphertext)}</span><small>{localDate(message.created_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</small>
            </div>)}</div>
            <form className="message-form" onSubmit={sendMessage}><input name="message" placeholder="Nachricht schreiben …" autoComplete="off" /><button type="submit" aria-label="Senden">↑</button></form>
          </div>}
        </section>}

        {view === 'map' && <section className="view"><MapPanel active toast={notify} /></section>}

        {view === 'region' && <section className="view">
          <div className="view-heading region-heading"><div><p className="eyebrow">IN DEINER NÄHE</p><h1>Region</h1></div><button className="primary-icon" onClick={() => setComposerOpen(true)} aria-label="Sidequest erstellen">+</button></div>
          <div className="filter-row">
            {[['all', 'Alle'], ['now', 'Jetzt'], ['today', 'Heute']].map(([value, label]) => <button key={value} className={`filter-chip ${questFilter === value ? 'active' : ''}`} onClick={() => setQuestFilter(value)}>{label}</button>)}
          </div>
          {!filteredQuests.length && <div className="empty-state"><strong>Keine Sidequests</strong><p>Starte die erste Aktion in deiner Region.</p></div>}
          <div className="quest-list">{filteredQuests.map((quest) => {
            const date = localDate(quest.starts_at);
            return <article className="quest-card" key={quest.id}>
              <div className="quest-card-head"><div><p className="eyebrow">{date.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }).toUpperCase()} · {date.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} UHR</p><h2>{quest.title}</h2></div>
                <div className="quest-avatar">{initials(quest.creator_name)}</div>
              </div>
              <p>{quest.description || 'Gemeinsam etwas erleben.'}</p>
              <div className="quest-meta"><span>von @{quest.creator_username}</span><span className="participant-count">{quest.participant_count}/{quest.max_participants} dabei</span></div>
              <div className="quest-actions">
                {quest.user_id === user.id
                  ? <button onClick={() => void questAction(quest, 'end')}>Sidequest beenden</button>
                  : <button className="join" onClick={() => void questAction(quest, 'join')}>Teilnehmen</button>}
                <button onClick={() => void questAction(quest, 'details')}>Details</button>
              </div>
            </article>;
          })}</div>
        </section>}

        {view === 'profile' && <section className="view">
          <div className="profile-head"><button className="icon-button" onClick={() => setView('region')}>‹</button><h1>Profil</h1><button className="text-button" onClick={() => void logout()}>Logout</button></div>
          <div className="profile-card">
            <div className="profile-avatar">{initials(user.name)}</div><h2>{user.name}</h2><p className="muted">@{user.username}</p>
            <div className="streak-row"><span className="flame">●</span><strong>{user.current_streak || 0}</strong><div><span>Aktueller Streak</span><small>Längster: {user.longest_streak || 0}</small></div></div>
          </div>
          <form className="profile-form" onSubmit={saveProfile}>
            <label className="field">Name<input value={profileName} onChange={(event) => setProfileName(event.target.value)} required /></label>
            <label className="field">Alter<input type="number" min={13} max={120} value={profileAge} onChange={(event) => setProfileAge(event.target.value)} /></label>
            <label className="field">Zeitzone<input value={profileTimezone} onChange={(event) => setProfileTimezone(event.target.value)} /></label>
            <button className="primary-button" type="submit">Profil speichern</button>
          </form>
          <button className="menu-row" onClick={() => setFriendsOpen(true)}><span>Freunde finden</span><span>›</span></button>
          {Boolean(user.is_admin) && <button className="menu-row admin-menu" onClick={() => setAdminOpen(true)}><span>Adminverwaltung</span><span>›</span></button>}
        </section>}
      </main>
      {view === 'region' && <button className="fab" onClick={() => setComposerOpen(true)} aria-label="Neue Sidequest">+</button>}
      <nav className="bottom-nav">
        {([['chat', 'Chat', 'chat-icon'], ['map', 'Map', 'map-icon'], ['region', 'Region', 'region-icon']] as const).map(([id, label, icon]) => (
          <button className={`nav-item ${view === id ? 'active' : ''}`} key={id} onClick={() => setView(id)}>
            <span className={`nav-icon ${icon}`} /><span>{label}</span>
          </button>
        ))}
      </nav>
      {friendsOpen && <FriendDirectory user={user} toast={notify} onClose={() => setFriendsOpen(false)} />}
      {adminOpen && Boolean(user.is_admin) && <AdminPanel user={user} toast={notify} onClose={() => setAdminOpen(false)} />}
      {composerOpen && <QuestComposer toast={notify} onClose={() => setComposerOpen(false)} onCreated={() => void loadQuests()} />}
      {toastMessage && <ToastMessage message={toastMessage} />}
    </div>
  );
}

export default App;
