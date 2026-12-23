import { useCallback, useEffect, useState } from 'react';

export const BASE = '/api/matches/demo';

export async function api(path, { body, token } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('You appear to be offline');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: res.status });
  return data;
}

// Loading / error / data for a GET, with retry and refresh.
export function useLoad(path, token) {
  const [state, setState] = useState({ loading: true });
  const reload = useCallback(async () => {
    try { setState({ loading: false, data: await api(path, { token }) }); }
    catch (e) { setState((s) => ({ loading: false, data: s.data, error: e.message })); }
  }, [path, token]);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}
