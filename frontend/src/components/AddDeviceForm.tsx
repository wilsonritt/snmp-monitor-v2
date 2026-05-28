import { useState } from 'react'
import type { Device, DeviceType } from '../types'

interface Props {
  onAdd: (d: Omit<Device, 'id'>) => Promise<void>
  onCancel: () => void
}

export function AddDeviceForm({ onAdd, onCancel }: Props) {
  const [form, setForm] = useState<Omit<Device, 'id'>>({
    name: '',
    host: '',
    community: 'public',
    version: '2c',
    device_type: 'standard',
    port: 161,
    ssh_user: null,
    ssh_password: null,
  })
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const set = (k: keyof typeof form, v: string | number | null) =>
    setForm((f) => ({ ...f, [k]: v }))

  const handleTypeChange = (type: string) => {
    setForm((f) => ({
      ...f,
      device_type: type as DeviceType,
      // Auto-switch only the well-known defaults (161 ↔ 22)
      port: f.port === 161 || f.port === 22 ? (type === 'zte_bng' ? 22 : 161) : f.port,
    }))
  }

  const isZte = form.device_type === 'zte_bng'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErr(null)
    setLoading(true)
    try {
      await onAdd(form)
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Erro desconhecido')
    } finally {
      setLoading(false)
    }
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="form-row">
        <label>Nome</label>
        <input value={form.name} onChange={(e) => set('name', e.target.value)} required placeholder="Router 1" />
      </div>
      <div className="form-row">
        <label>Host / IP</label>
        <input value={form.host} onChange={(e) => set('host', e.target.value)} required placeholder="192.168.1.1" />
      </div>
      <div className="form-row">
        <label>Tipo</label>
        <select value={form.device_type} onChange={(e) => handleTypeChange(e.target.value)}>
          <option value="standard">Interfaces (IF-MIB)</option>
          <option value="zte_bng">ZTE BNG (PPPoE)</option>
        </select>
      </div>

      {isZte ? (
        <>
          <div className="form-row">
            <label>Usuário SSH</label>
            <input
              value={form.ssh_user ?? ''}
              onChange={(e) => set('ssh_user', e.target.value || null)}
              placeholder="admin"
              autoComplete="off"
            />
          </div>
          <div className="form-row">
            <label>Senha SSH</label>
            <input
              type="password"
              value={form.ssh_password ?? ''}
              onChange={(e) => set('ssh_password', e.target.value || null)}
              autoComplete="new-password"
            />
          </div>
        </>
      ) : (
        <>
          <div className="form-row">
            <label>Community</label>
            <input value={form.community} onChange={(e) => set('community', e.target.value)} required />
          </div>
          <div className="form-row">
            <label>Versão SNMP</label>
            <select value={form.version} onChange={(e) => set('version', e.target.value)}>
              <option value="2c">v2c</option>
              <option value="1">v1</option>
            </select>
          </div>
        </>
      )}

      <div className="form-row">
        <label>Porta</label>
        <input
          type="number"
          value={form.port}
          onChange={(e) => set('port', parseInt(e.target.value) || (isZte ? 22 : 161))}
          min={1}
          max={65535}
        />
      </div>
      {err && <span style={{ color: '#f87171', fontSize: 13 }}>{err}</span>}
      <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
        <button type="submit" className="btn-primary" disabled={loading}>
          {loading ? 'Adicionando…' : 'Adicionar'}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancelar
        </button>
      </div>
    </form>
  )
}
