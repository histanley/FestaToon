import type {
  AuthOwnerProfile,
  AuthTokensResponse,
  CreateEventInput,
  Event,
  LoginOwnerInput,
  RegisterOwnerInput,
  UpdateEventInput,
} from '@festatoon/shared';

const SESSION_STORAGE_KEY = 'festatoon.operator.session';

export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  owner: AuthOwnerProfile;
}

export class ApiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export function getApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';
}

export function loadStoredSession(): StoredSession | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const raw = window.localStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw) as StoredSession;
  } catch {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
    return null;
  }
}

export function saveStoredSession(tokens: AuthTokensResponse): StoredSession {
  const session: StoredSession = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    owner: tokens.owner,
  };
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  }
  return session;
}

export function clearStoredSession(): void {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem(SESSION_STORAGE_KEY);
  }
}

async function parseJsonError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string };
    return body.message ?? `Erro inesperado (${response.status})`;
  } catch {
    return `Erro inesperado (${response.status})`;
  }
}

async function refreshCurrentSession(refreshToken: string): Promise<StoredSession | null> {
  const response = await fetch(`${getApiBaseUrl()}/v1/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
  });

  if (!response.ok) {
    clearStoredSession();
    return null;
  }

  const tokens = (await response.json()) as AuthTokensResponse;
  return saveStoredSession(tokens);
}

async function authorizedFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const session = loadStoredSession();
  if (!session) {
    throw new ApiClientError(401, 'Sessão não encontrada. Faça login novamente');
  }

  const perform = async (token: string) =>
    fetch(`${getApiBaseUrl()}${path}`, {
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
        Authorization: `Bearer ${token}`,
      },
    });

  let response = await perform(session.accessToken);
  if (response.status === 401) {
    const renewed = await refreshCurrentSession(session.refreshToken);
    if (!renewed) {
      throw new ApiClientError(401, 'Sua sessão expirou. Faça login novamente');
    }
    response = await perform(renewed.accessToken);
  }

  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export async function registerOwner(input: RegisterOwnerInput): Promise<StoredSession> {
  const response = await fetch(`${getApiBaseUrl()}/v1/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }

  const tokens = (await response.json()) as AuthTokensResponse;
  return saveStoredSession(tokens);
}

export async function loginOwner(input: LoginOwnerInput): Promise<StoredSession> {
  const response = await fetch(`${getApiBaseUrl()}/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });

  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }

  const tokens = (await response.json()) as AuthTokensResponse;
  return saveStoredSession(tokens);
}

export async function logoutOwner(): Promise<void> {
  const session = loadStoredSession();
  clearStoredSession();
  if (!session) {
    return;
  }

  await fetch(`${getApiBaseUrl()}/v1/auth/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken: session.refreshToken }),
  }).catch(() => undefined);
}

export async function getCurrentOwner(): Promise<AuthOwnerProfile> {
  const data = await authorizedFetch<{ owner: AuthOwnerProfile }>('/v1/auth/me');
  return data.owner;
}

export async function listEvents(): Promise<Event[]> {
  const data = await authorizedFetch<{ events: Event[] }>('/v1/events');
  return data.events;
}

export async function createEvent(input: CreateEventInput): Promise<Event> {
  const data = await authorizedFetch<{ event: Event }>('/v1/events', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return data.event;
}

export async function getEvent(id: string): Promise<Event> {
  const data = await authorizedFetch<{ event: Event }>(`/v1/events/${id}`);
  return data.event;
}

export async function updateEvent(id: string, input: UpdateEventInput): Promise<Event> {
  const data = await authorizedFetch<{ event: Event }>(`/v1/events/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
  return data.event;
}

export async function deleteEvent(id: string): Promise<void> {
  await authorizedFetch<void>(`/v1/events/${id}`, {
    method: 'DELETE',
  });
}
