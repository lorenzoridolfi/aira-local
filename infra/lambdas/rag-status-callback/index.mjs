const API_BASE_URL = process.env.API_BASE_URL;
const INTERNAL_TOKEN = process.env.INTERNAL_TOKEN;

export const handler = async (event) => {
  const { documentId, status } = event;
  const url = `${API_BASE_URL}/internal/documents/${documentId}/status`;

  let res;
  try {
    res = await fetch(url, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': INTERNAL_TOKEN,
      },
      body: JSON.stringify({ status }),
    });
  } catch (err) {
    const msg = `Network error calling ${url}: ${String(err)}`;
    console.log(JSON.stringify({ level: 'error', service: 'rag-status-callback', documentId, status, url, error: msg }));
    throw new Error(msg);
  }

  if (res.ok) {
    return { success: true, documentId, status, httpStatus: res.status };
  }

  const body = (await res.text().catch(() => '')).slice(0, 1024);
  const msg = `HTTP ${res.status} from ${url}: ${body}`;
  console.log(JSON.stringify({ level: 'error', service: 'rag-status-callback', documentId, status, httpStatus: res.status, url, body }));
  throw new Error(msg);
};
