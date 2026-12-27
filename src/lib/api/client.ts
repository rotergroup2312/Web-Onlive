import { useAuthStore } from '../store/useAuthStore';
import { API_CONFIG } from './config';

export interface TenantContext {
  organizationId: string;
  websiteId: string;
}

export function getActiveTenantContext(): TenantContext {
  const { activeOrganizationId, activeWebsiteId } = useAuthStore.getState();
  return {
    organizationId: activeOrganizationId,
    websiteId: activeWebsiteId,
  };
}

export async function withMockLatency<T>(producer: () => T): Promise<T> {
  if (API_CONFIG.mockDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, API_CONFIG.mockDelayMs));
  }
  return producer();
}

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit & { mockHandler: (ctx: TenantContext) => T }
): Promise<T> {
  const ctx = getActiveTenantContext();

  if (API_CONFIG.mode === 'mock') {
    return withMockLatency(() => options.mockHandler(ctx));
  }

  const { mockHandler: _unused, ...fetchOptions } = options;
  const response = await fetch(`${API_CONFIG.baseUrl}${endpoint}`, {
    ...fetchOptions,
    headers: {
      'Content-Type': 'application/json',
      'X-Organization-Id': ctx.organizationId,
      'X-Website-Id': ctx.websiteId,
      ...(fetchOptions.headers ?? {}),
    },
  });

  if (!response.ok) {
    throw new Error(`API xətası: ${response.status} ${response.statusText}`);
  }
  return (await response.json()) as T;
}
