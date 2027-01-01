export function workspaceId(storage = localStorage) {
  const key = 'researchlens.workspace.v1';
  const existing = storage.getItem(key);
  if (existing && /^[a-f0-9-]{36}$/i.test(existing)) return existing;
  const id = crypto.randomUUID();
  storage.setItem(key, id);
  return id;
}

export async function readingList(id, { method = 'GET', paper, paperId, fetcher = fetch } = {}) {
  const response = await fetcher('/api/reading-list' + (paperId ? '?' + new URLSearchParams({ paper_id: paperId }) : ''), {
    method,
    headers: { 'X-Workspace-ID': id, ...(paper ? { 'Content-Type': 'application/json' } : {}) },
    ...(paper ? { body: JSON.stringify(paper) } : {})
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw Error(typeof body.detail === 'string' ? body.detail : 'Reading list request failed (' + response.status + ').');
  }
  return response.status === 204 ? undefined : response.json();
}
