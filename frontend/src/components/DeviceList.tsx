import type { Device } from '../types'

interface Props {
  devices: Device[]
  selectedId: string | null
  onSelect: (d: Device) => void
  onRemove: (id: string) => void
  onAdd: () => void
}

const TYPE_LABEL: Record<string, string> = {
  standard: 'IF-MIB',
  zte_bng: 'ZTE PPPoE',
}

export function DeviceList({ devices, selectedId, onSelect, onRemove, onAdd }: Props) {
  return (
    <div className="sidebar">
      <div className="sidebar-header">
        <span className="sidebar-title">Dispositivos</span>
        <button className="btn-icon" onClick={onAdd} title="Adicionar dispositivo">+</button>
      </div>
      <div className="device-list">
        {devices.length === 0 && (
          <p style={{ color: '#64748b', fontSize: 13, padding: '12px 0' }}>
            Nenhum dispositivo. Clique em + para adicionar.
          </p>
        )}
        {devices.map((d) => (
          <div
            key={d.id}
            className={`device-item ${selectedId === d.id ? 'active' : ''}`}
            onClick={() => onSelect(d)}
          >
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="device-name">{d.name}</div>
              <div className="device-meta">{d.host} · {TYPE_LABEL[d.device_type] ?? d.device_type}</div>
            </div>
            <button
              className="btn-remove"
              title="Remover"
              onClick={(e) => { e.stopPropagation(); onRemove(d.id) }}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
