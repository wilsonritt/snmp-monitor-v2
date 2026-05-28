import type { Device, Target } from './types'

const BASE = '/api'

function authHeaders(): Record<string, string> {
  const token = sessionStorage.getItem('captcha-token')
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function request<T>(path: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    ...opts,
  })
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }))
    throw new Error(err.detail ?? res.statusText)
  }
  return res.json()
}

export const api = {
  listDevices: () => request<Device[]>('/devices'),

  addDevice: (data: Omit<Device, 'id'>) =>
    request<Device>('/devices', { method: 'POST', body: JSON.stringify(data) }),

  removeDevice: (id: string) =>
    request<{ ok: boolean }>(`/devices/${id}`, { method: 'DELETE' }),

  listTargets: (deviceId: string, search = '', limit = 200) => {
    const qs = new URLSearchParams({ search, limit: String(limit) })
    return request<Target[]>(`/devices/${deviceId}/targets?${qs}`)
  },

  startSession: (deviceId: string, targetIndex: string, interval: number) =>
    request<{ session_id: string }>('/sessions', {
      method: 'POST',
      body: JSON.stringify({ device_id: deviceId, target_index: targetIndex, interval }),
    }),

  stopSession: (sessionId: string) =>
    request<{ ok: boolean }>(`/sessions/${sessionId}`, { method: 'DELETE' }),
}
