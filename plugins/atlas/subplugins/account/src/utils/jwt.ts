function tokenClaim(token: string | null, name: string): string | undefined {
  const payload = token?.split('.')[1]
  if (!payload) return undefined
  try {
    const bytes = Uint8Array.from(atob(payload.replace(/-/g, '+').replace(/_/g, '/')), char => char.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>
    const value = claims[name]
    return typeof value === 'string' && value ? value : undefined
  } catch {
    return undefined
  }
}

// The access token carries the email claim; Atlas3's user object does not.
export function tokenEmail(token: string | null): string | undefined {
  return tokenClaim(token, 'email')
}

export function tokenSubject(token: string | null): string | undefined {
  return tokenClaim(token, 'sub')
}
