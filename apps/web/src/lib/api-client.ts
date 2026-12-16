import type {
  AuthOwnerProfile,
  AuthTokensResponse,
  CreateEventInput,
  CreditSummaryResponse,
  Event,
  EventGalleryItem,
  EventPurgeResult,
  GuestJobTracking,
  LoginOwnerInput,
  PresignUploadResponse,
  PublicEventInfo,
  RegisterOwnerInput,
  UpdateEventInput,
  UpdateWallItemAction,
  WallDevice,
  WallMuralItem,
  WallStateResponse,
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

async function authorizedRawFetch(path: string, init?: RequestInit): Promise<Response> {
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

  return response;
}

async function authorizedFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await authorizedRawFetch(path, init);

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function authorizedFetchBlob(path: string): Promise<Blob> {
  const response = await authorizedRawFetch(path);
  return response.blob();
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

export async function getGuestEvent(code: string): Promise<PublicEventInfo> {
  const response = await fetch(`${getApiBaseUrl()}/v1/guest/events/${encodeURIComponent(code)}`);
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }
  const data = (await response.json()) as { event: PublicEventInfo };
  return data.event;
}

export async function submitGuestSelfie(params: {
  code: string;
  file: Blob;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  guestName: string;
  guestMessage?: string;
  guestEmail?: string;
  copies: number;
  consentAccepted: true;
  consentVersion: string;
}): Promise<{
  jobId: string;
  status: string;
  copies: number;
  deliveryToken: string;
  trackingUrl: string;
}> {
  const encodedCode = encodeURIComponent(params.code);

  const presignRes = await fetch(`${getApiBaseUrl()}/v1/guest/events/${encodedCode}/uploads/presign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contentType: params.contentType,
      sizeBytes: params.file.size,
    }),
  });
  if (!presignRes.ok) {
    throw new ApiClientError(presignRes.status, await parseJsonError(presignRes));
  }
  const presign = (await presignRes.json()) as PresignUploadResponse;

  const uploadRes = await fetch(presign.uploadUrl, {
    method: presign.method,
    headers: presign.requiredHeaders,
    body: params.file,
  });
  if (!uploadRes.ok) {
    throw new ApiClientError(uploadRes.status, 'Falha ao enviar sua selfie para o servidor');
  }

  const createJobRes = await fetch(`${getApiBaseUrl()}/v1/guest/events/${encodedCode}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stagingKey: presign.stagingKey,
      guestName: params.guestName,
      guestMessage: params.guestMessage,
      guestEmail: params.guestEmail,
      copies: params.copies,
      consentAccepted: params.consentAccepted,
      consentVersion: params.consentVersion,
    }),
  });

  if (!createJobRes.ok) {
    throw new ApiClientError(createJobRes.status, await parseJsonError(createJobRes));
  }

  return (await createJobRes.json()) as {
    jobId: string;
    status: string;
    copies: number;
    deliveryToken: string;
    trackingUrl: string;
  };
}

export async function getGuestJobTracking(deliveryToken: string): Promise<GuestJobTracking> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/guest/jobs/${encodeURIComponent(deliveryToken)}`,
  );
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }
  const data = (await response.json()) as { job: GuestJobTracking };
  return data.job;
}

export async function sendGuestResultEmail(
  deliveryToken: string,
  email: string,
): Promise<{ ok: boolean; sentTo: string; messageId: string }> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/guest/jobs/${encodeURIComponent(deliveryToken)}/email`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email }),
    },
  );
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }
  return (await response.json()) as { ok: boolean; sentTo: string; messageId: string };
}

export async function pairWallDevice(code: string): Promise<WallStateResponse> {
  const response = await fetch(`${getApiBaseUrl()}/v1/wall/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }
  return (await response.json()) as WallStateResponse;
}

export async function getWallState(code: string): Promise<WallStateResponse> {
  const response = await fetch(
    `${getApiBaseUrl()}/v1/wall/${encodeURIComponent(code)}/state`,
  );
  if (!response.ok) {
    throw new ApiClientError(response.status, await parseJsonError(response));
  }
  return (await response.json()) as WallStateResponse;
}

export async function listWallDevices(eventId: string): Promise<WallDevice[]> {
  const data = await authorizedFetch<{ devices: WallDevice[] }>(
    `/v1/events/${encodeURIComponent(eventId)}/wall-devices`,
  );
  return data.devices;
}

export async function createWallDevice(eventId: string, name: string): Promise<WallDevice> {
  const data = await authorizedFetch<{ device: WallDevice }>(
    `/v1/events/${encodeURIComponent(eventId)}/wall-devices`,
    {
      method: 'POST',
      body: JSON.stringify({ name }),
    },
  );
  return data.device;
}

export async function deleteWallDevice(eventId: string, deviceId: string): Promise<void> {
  await authorizedFetch<void>(
    `/v1/events/${encodeURIComponent(eventId)}/wall-devices/${encodeURIComponent(deviceId)}`,
    { method: 'DELETE' },
  );
}

export async function listEventWallItems(eventId: string): Promise<WallMuralItem[]> {
  const data = await authorizedFetch<{ items: WallMuralItem[] }>(
    `/v1/events/${encodeURIComponent(eventId)}/wall/items`,
  );
  return data.items;
}

export async function updateEventWallItem(
  eventId: string,
  jobId: string,
  action: UpdateWallItemAction,
): Promise<WallMuralItem[]> {
  const data = await authorizedFetch<{ items: WallMuralItem[] }>(
    `/v1/events/${encodeURIComponent(eventId)}/wall/items/${encodeURIComponent(jobId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(action),
    },
  );
  return data.items;
}

export async function listEventGallery(
  eventId: string,
): Promise<{ items: EventGalleryItem[]; consentsCount: number }> {
  return authorizedFetch<{ items: EventGalleryItem[]; consentsCount: number }>(
    `/v1/events/${encodeURIComponent(eventId)}/gallery`,
  );
}

export async function downloadEventGalleryZip(eventId: string): Promise<Blob> {
  return authorizedFetchBlob(`/v1/events/${encodeURIComponent(eventId)}/gallery/export.zip`);
}

export async function downloadEventMuralPng(eventId: string): Promise<Blob> {
  return authorizedFetchBlob(`/v1/events/${encodeURIComponent(eventId)}/gallery/mural.png`);
}

export async function purgeEventData(eventId: string): Promise<EventPurgeResult> {
  const data = await authorizedFetch<{ result: EventPurgeResult }>(
    `/v1/events/${encodeURIComponent(eventId)}/purge`,
    { method: 'POST' },
  );
  return data.result;
}

export interface PurchaseCreditResult {
  payment: {
    paymentId: string;
    provider: string;
    packageId: string;
    packageName: string;
    creditsAdded: number;
    priceCents: number;
    confirmedAt: string;
  };
  balance: number;
  isDemoMode: boolean;
  hasPurchasedCredits: boolean;
}

export async function getBillingSummary(): Promise<CreditSummaryResponse> {
  return authorizedFetch<CreditSummaryResponse>('/v1/billing/summary');
}

export async function purchaseCreditPackage(packageId: string): Promise<PurchaseCreditResult> {
  return authorizedFetch<PurchaseCreditResult>('/v1/billing/purchase', {
    method: 'POST',
    body: JSON.stringify({ packageId }),
  });
}
