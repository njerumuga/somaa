interface WorkerResponse {
  ok: boolean;
  status: number;
  body: unknown;
}

export async function requestWorker(
  path: string,
  payload: unknown,
  timeoutMs = 20000,
): Promise<WorkerResponse> {
  const baseUrl = process.env.WORKER_INTERNAL_URL;
  const token = process.env.WORKER_INTERNAL_TOKEN;
  if (!baseUrl || !token) {
    throw new Error('Worker internal service is not configured.');
  }

  const response = await fetch(new URL(path, baseUrl), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(timeoutMs),
  });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error(`Worker returned a non-JSON response (${response.status}).`);
  }

  return { ok: response.ok, status: response.status, body };
}

export function workerError(body: unknown): string {
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const message = body.error;
    if (typeof message === 'string') return message;
  }
  return 'The worker could not complete this request.';
}
