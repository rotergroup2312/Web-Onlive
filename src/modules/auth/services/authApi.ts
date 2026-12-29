import type { Role } from '../../../lib/rbac/types';

export interface AuthUserDto {
  id: string;
  fullName: string;
  email: string;
  role: Role;
  title: string;
  organizationId: string;
  organizationName: string;
  websiteId: string;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthStatusResponse {
  needsSetup: boolean;
  hasUsers: boolean;
  databaseDriver: 'mysql' | 'sqlite';
  mysqlConfigured: boolean;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: AuthUserDto;
  databaseDriver: 'mysql' | 'sqlite';
}

export class AuthApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AuthApiError';
    this.status = status;
  }
}

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new AuthApiError(text || `HTTP ${res.status}`, res.status);
  }
  if (!res.ok) {
    const err = parsed as {
      message?: string;
      error?: string;
      issues?: Array<{ message?: string }>;
    };
    throw new AuthApiError(
      err.issues?.[0]?.message || err.message || err.error || `HTTP ${res.status}`,
      res.status
    );
  }
  return parsed as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  return parseJson<AuthStatusResponse>(res);
}

export interface AuthTwoFactorChallengeResponse {
  requiresTwoFactor: true;
  challengeToken: string;
  userEmail: string;
}

export interface AuthMeResponse {
  user: AuthUserDto;
  token?: string;
  databaseDriver: 'mysql' | 'sqlite';
  tenantId?: string | null;
  tenantName?: string | null;
  tenantRoleId?: string | null;
  tenantRoleName?: string | null;
  permissionsVersion?: number;
  twoFactorEnabled?: boolean;
  effectivePermissions?: string[];
  deniedOverrideCodes?: string[];
  subscription?: import('../../saas/types').SubscriptionSummaryDto | null;
}

export async function loginApi(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse | AuthTwoFactorChallengeResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<AuthSessionResponse | AuthTwoFactorChallengeResponse>(res);
}

export async function verifyTwoFactorLoginApi(payload: {
  challengeToken: string;
  code: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/2fa/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function fetchAuthMeApi(token?: string | null): Promise<AuthMeResponse> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch('/api/auth/me', {
    method: 'GET',
    cache: 'no-store',
    credentials: 'same-origin',
    headers,
  });
  return parseJson<AuthMeResponse>(res);
}

export async function bootstrapAdminApi(payload: {
  fullName: string;
  companyName: string;
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/bootstrap', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function logoutApi(token: string | null): Promise<void> {
  try {
    const headers: Record<string, string> = {
      'X-Requested-With': 'XMLHttpRequest',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
    });
  } catch {
    // Non-fatal on network hiccup
  }
}
