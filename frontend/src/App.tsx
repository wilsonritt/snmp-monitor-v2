import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from './api'
import { useMonitor } from './hooks/useMonitor'
import { DeviceList } from './components/DeviceList'
import { AddDeviceForm } from './components/AddDeviceForm'
import { TargetList } from './components/TargetList'
import { TrafficChart } from './components/TrafficChart'
import { CaptchaGate } from './components/CaptchaGate'
import type { Device, Target } from './types'

const STORAGE_KEY = 'snmp-monitor-devices'

function saveDevicesToStorage(devs: Device[]) {
  // Store configs without backend IDs so we can re-register on next load
  localStorage.setItem(STORAGE_KEY, JSON.stringify(devs.map(({ id: _id, ...rest }) => rest)))
}

export default function App() {
  const [verified, setVerified] = useState(() => !!sessionStorage.getItem('captcha-token'))

  if (!verified) {
    return <CaptchaGate onVerified={() => setVerified(true)} />
  }

  return <AppInner />
}

function AppInner() {
  const [devices, setDevices] = useState<Device[]>([])
  const [selectedDevice, setSelectedDevice] = useState<Device | null>(null)
  const [targets, setTargets] = useState<Target[]>([])
  const [targetsLoading, setTargetsLoading] = useState(false)
  const [targetsError, setTargetsError] = useState<string | null>(null)
  const [selectedTarget, setSelectedTarget] = useState<Target | null>(null)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [pollingInterval, setPollingInterval] = useState(5)
  const [showAddForm, setShowAddForm] = useState(false)

  const sessionIdRef = useRef<string | null>(null)
  useEffect(() => { sessionIdRef.current = sessionId }, [sessionId])

  const { points, error: wsError, connected, clear } = useMonitor(sessionId)

  const stopCurrentSession = useCallback(() => {
    const sid = sessionIdRef.current
    if (sid) {
      api.stopSession(sid).catch(console.error)
      setSessionId(null)
      clear()
    }
  }, [clear])

  const loadTargets = useCallback(
    (deviceId: string, search = '') => {
      setTargetsLoading(true)
      setTargetsError(null)
      api
        .listTargets(deviceId, search)
        .then(setTargets)
        .catch((e: Error) => setTargetsError(e.message))
        .finally(() => setTargetsLoading(false))
    },
    [],
  )

  // Restore devices from localStorage on startup by re-registering with backend
  useEffect(() => {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return
    let configs: Omit<Device, 'id'>[]
    try { configs = JSON.parse(raw) } catch { return }
    if (!configs.length) return
    Promise.all(configs.map((c) => api.addDevice(c)))
      .then((registered) => setDevices(registered))
      .catch(console.error)
  }, [])

  // When device changes: reset state; auto-load targets for non-ZTE devices.
  useEffect(() => {
    if (!selectedDevice) {
      setTargets([])
      return
    }
    stopCurrentSession()
    setTargets([])
    setSelectedTarget(null)
    setTargetsError(null)

    if (selectedDevice.device_type !== 'zte_bng') {
      // IF-MIB and similar: small number of interfaces, load immediately.
      loadTargets(selectedDevice.id)
    }
    // ZTE BNG: too many subscribers to load blindly — user searches explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDevice?.id])

  const handleSearch = useCallback(
    (q: string) => {
      if (!selectedDevice) return
      setSelectedTarget(null)
      stopCurrentSession()
      loadTargets(selectedDevice.id, q)
    },
    [selectedDevice, loadTargets, stopCurrentSession],
  )

  const handleSelectTarget = useCallback(
    (t: Target) => {
      stopCurrentSession()
      setSelectedTarget(t)
      // Não inicia automaticamente — usuário clica em "Iniciar"
    },
    [stopCurrentSession],
  )

  const handleStartSession = useCallback(async () => {
    if (!selectedTarget || !selectedDevice) return
    stopCurrentSession()
    try {
      const { session_id } = await api.startSession(
        selectedDevice.id,
        selectedTarget.index,
        pollingInterval,
      )
      setSessionId(session_id)
    } catch (e) {
      console.error(e)
    }
  }, [selectedDevice, selectedTarget, pollingInterval, stopCurrentSession])

  const handleAddDevice = async (data: Omit<Device, 'id'>) => {
    const d = await api.addDevice(data)
    setDevices((prev) => {
      const next = [...prev, d]
      saveDevicesToStorage(next)
      return next
    })
    setShowAddForm(false)
    setSelectedDevice(d)
  }

  const handleRemoveDevice = async (id: string) => {
    await api.removeDevice(id)
    setDevices((prev) => {
      const next = prev.filter((d) => d.id !== id)
      saveDevicesToStorage(next)
      return next
    })
    if (selectedDevice?.id === id) {
      stopCurrentSession()
      setSelectedDevice(null)
    }
  }

  return (
    <div className="layout">
      <header className="topbar">
        <span className="logo">SNMP Monitor</span>
        {selectedTarget && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <label style={{ color: '#94a3b8', fontSize: 13 }}>
              Intervalo:&nbsp;
              <select
                className="interval-select"
                value={pollingInterval}
                onChange={(e) => setPollingInterval(Number(e.target.value))}
              >
                {[1, 2, 5, 10, 30, 60].map((v) => (
                  <option key={v} value={v}>{v}s</option>
                ))}
              </select>
            </label>
            <button className="btn-primary" onClick={handleStartSession}>Iniciar</button>
            <button className="btn-danger" onClick={stopCurrentSession} disabled={!sessionId}>Parar</button>
          </div>
        )}
      </header>

      <div className="main-area">
        <DeviceList
          devices={devices}
          selectedId={selectedDevice?.id ?? null}
          onSelect={setSelectedDevice}
          onRemove={handleRemoveDevice}
          onAdd={() => setShowAddForm(true)}
        />

        <div className="content">
          {showAddForm && (
            <div className="card">
              <p className="card-title">Novo Dispositivo</p>
              <AddDeviceForm onAdd={handleAddDevice} onCancel={() => setShowAddForm(false)} />
            </div>
          )}

          {!showAddForm && !selectedDevice && (
            <div className="empty-state">
              <p>Selecione ou adicione um dispositivo para começar.</p>
            </div>
          )}

          {!showAddForm && selectedDevice && (
            <>
              {targetsError && (
                <div className="alert-error">Erro ao carregar alvos: {targetsError}</div>
              )}
              <div className="content-split">
                <TargetList
                  targets={targets}
                  loading={targetsLoading}
                  selectedIndex={selectedTarget?.index ?? null}
                  onSelect={handleSelectTarget}
                  deviceType={selectedDevice.device_type}
                  onSearch={selectedDevice.device_type === 'zte_bng' ? handleSearch : undefined}
                />
                <div className="monitor-area">
                  {wsError && <div className="alert-error">{wsError}</div>}
                  {!selectedTarget ? (
                    <div className="empty-state">
                      <p>Selecione um alvo e clique em <strong>Iniciar</strong>.</p>
                    </div>
                  ) : (
                    <TrafficChart
                      points={points}
                      label={`${selectedDevice.name} · ${selectedTarget.name}`}
                      connected={connected}
                      deviceType={selectedDevice.device_type}
                    />
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
