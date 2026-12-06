export async function fetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'fetch');
  }

  const res = await fetch(input, {
    credentials: 'same-origin',
    ...init,
    headers,
  });

  const rawText = await res.text();
  const trimmed = rawText.trimStart();

  let parsed: unknown = null;
  if (trimmed) {
    if (trimmed.startsWith('<')) {
      throw new Error(
        `Received HTML instead of JSON (HTTP ${res.status}). Ensure your browser session is active and the backend server is reachable.`,
      );
    }
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(
        `Invalid JSON response from server (HTTP ${res.status}): ${trimmed.slice(0, 120)}`,
      );
    }
  }

  if (!res.ok) {
    const errObj = parsed as { error?: string; message?: string } | null;
    throw new Error(
      errObj?.error || errObj?.message || `Request failed with status ${res.status}`,
    );
  }

  return parsed as T;
}
