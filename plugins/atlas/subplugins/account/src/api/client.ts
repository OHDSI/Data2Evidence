export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  body?: unknown
  token?: string | null
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly serverMessage?: string,
  ) {
    super(message)
  }
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/d2e'

export async function apiFetch<T>(path: string, opts: ApiFetchOptions = {}): Promise<T> {
  const headers: Record<string, string> = {}
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'

  const url = `${API_BASE_URL}${path}`
  const response = await fetch(url, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })

  const text = await response.text()
  const data = text ? safeJson(text) : undefined

  if (!response.ok) {
    const serverMessage =
      data && typeof data === 'object' && 'message' in data ? String((data as { message: unknown }).message) : undefined
    throw new ApiError(`Request to ${url} failed: ${response.status}`, response.status, serverMessage)
  }

  return data as T
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}
