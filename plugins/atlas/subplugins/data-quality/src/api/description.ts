const CONFIG_URL = '/d2e/system-portal/config/types';
const TIMEOUT_MS = 5_000;
const DESCRIPTION = 'data-quality-description';
const DESCRIPTION_DISPLAY = 'data-quality-description-display';

export async function getDataQualityDescription(token: string): Promise<string> {
  const query = new URLSearchParams({
    types: JSON.stringify([DESCRIPTION, DESCRIPTION_DISPLAY]),
  });
  try {
    const response = await fetch(`${CONFIG_URL}?${query}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText || 'request failed'}`);
    }
    const configs = (await response.json()) as Record<string, string | undefined> | null;
    return configs?.[DESCRIPTION_DISPLAY] === '1' ? (configs[DESCRIPTION] ?? '').trim() : '';
  } catch (cause) {
    console.error('[data-quality] could not load the data quality description', cause);
    return '';
  }
}
