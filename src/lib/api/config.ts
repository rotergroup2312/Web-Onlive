export type ApiMode = 'mock' | 'rest';

/**
 * Single configuration switch to toggle between the built-in mock service layer
 * and a real REST backend API without modifying any module code.
 */
export const API_CONFIG = {
  mode: (import.meta.env.VITE_API_MODE as ApiMode | undefined) ?? 'mock',
  baseUrl: (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '/api/v1',
  mockDelayMs: 180,
} as const;
