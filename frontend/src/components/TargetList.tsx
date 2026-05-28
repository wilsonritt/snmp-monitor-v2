import { useState, useEffect, useRef } from 'react'
import type { Target } from '../types'

interface Props {
  targets: Target[]
  loading: boolean
  selectedIndex: string | null
  onSelect: (t: Target) => void
  deviceType: string
  // Server-side search (ZTE BNG): called with the query string
  onSearch?: (q: string) => void
}

export function TargetList({ targets, loading, selectedIndex, onSelect, deviceType, onSearch }: Props) {
  const [query, setQuery] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const isZte = deviceType === 'zte_bng'

  // For client-side filtering (IF-MIB), apply locally
  const displayed = isZte
    ? targets  // already filtered server-side
    : targets.filter(
        (t) =>
          t.name.toLowerCase().includes(query.toLowerCase()) ||
          t.description.toLowerCase().includes(query.toLowerCase()),
      )

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && isZte && onSearch) {
      onSearch(query)
    }
  }

  // Auto-focus search on mount for ZTE
  useEffect(() => {
    if (isZte) inputRef.current?.focus()
  }, [isZte])

  return (
    <div className="target-panel">
      <div className="target-header">
        <span className="section-label">
          {isZte ? 'Assinantes PPPoE' : 'Interfaces'}
        </span>
        {targets.length > 0 && (
          <span style={{ color: '#64748b', fontSize: 12 }}>{targets.length} encontrados</span>
        )}
      </div>

      <div style={{ display: 'flex', gap: 6, padding: '0 8px 4px' }}>
        <input
          ref={inputRef}
          className="search-input"
          style={{ flex: 1, margin: 0 }}
          placeholder={isZte ? 'Nome do assinante… (Enter para buscar)' : 'Filtrar…'}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={loading}
        />
        {isZte && onSearch && (
          <button
            className="btn-primary"
            style={{ padding: '6px 12px', fontSize: 13 }}
            onClick={() => onSearch(query)}
            disabled={loading}
          >
            {loading ? '…' : 'Buscar'}
          </button>
        )}
      </div>

      {isZte && !loading && targets.length === 0 && (
        <p className="state-msg" style={{ padding: '8px 14px' }}>
          Digite o nome do assinante e pressione Buscar.
        </p>
      )}

      <div className="target-list">
        {loading && <p className="state-msg">Carregando…</p>}
        {!loading && displayed.length === 0 && targets.length > 0 && (
          <p className="state-msg">Nenhum resultado.</p>
        )}
        {!loading &&
          displayed.map((t) => (
            <div
              key={t.index}
              className={`target-item ${selectedIndex === t.index ? 'active' : ''}`}
              onClick={() => onSelect(t)}
            >
              <span className="target-name">{t.name}</span>
              {t.description && <span className="target-desc">{t.description}</span>}
              {t.mac && <span className="target-mac">{t.mac}</span>}
              {t.vlan && <span className="target-vlan">VLAN {t.vlan}</span>}
            </div>
          ))}
      </div>
    </div>
  )
}
