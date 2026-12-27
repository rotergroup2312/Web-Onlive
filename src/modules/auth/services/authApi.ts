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

async function parseJson<T>(res: Response): Promise<T> {
  const text = await res.text();
  let parsed: unknown = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const err = parsed as {
      message?: string;
      error?: string;
      issues?: Array<{ message?: string }>;
    };
    throw new Error(err.issues?.[0]?.message || err.message || err.error || `HTTP ${res.status}`);
  }
  return parsed as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const res = await fetch('/api/auth/status', {
    method: 'GET',
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  return parseJson<AuthStatusResponse>(res);
}

export async function loginApi(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function registerApi(payload: {
  fullName: string;
  companyName: string;
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await fetch('/api/auth/register', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify(payload),
  });
  return parseJson<AuthSessionResponse>(res);
}

export async function logoutApi(token: string | null): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${token}`,
      },
    });
  } catch {
    // Non-fatal on network hiccup
  }
}
