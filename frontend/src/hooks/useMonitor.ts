import { useEffect, useRef, useCallback, useState } from 'react'
import type { MetricPoint, WsMessage } from '../types'

const MAX_POINTS = 300

export function useMonitor(sessionId: string | null) {
  const [points, setPoints] = useState<MetricPoint[]>([])
  const [error, setError] = useState<string | null>(null)
  const [connected, setConnected] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)

  const clear = useCallback(() => setPoints([]), [])

  useEffect(() => {
    if (!sessionId) {
      wsRef.current?.close()
      wsRef.current = null
      setPoints([])
      setConnected(false)
      return
    }

    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${protocol}://${window.location.host}/ws/${sessionId}`)
    wsRef.current = ws

    ws.onopen = () => setConnected(true)
    ws.onclose = () => setConnected(false)
    ws.onerror = () => setError('WebSocket connection failed')

    ws.onmessage = (ev) => {
      const msg: WsMessage = JSON.parse(ev.data)
      if (msg.type === 'error') {
        setError(msg.message ?? 'Unknown error')
        return
      }
      if (msg.type === 'metric' && msg.timestamp != null) {
        setPoints((prev) => {
          const next = [
            ...prev,
            { timestamp: msg.timestamp!, in_bps: msg.in_bps ?? 0, out_bps: msg.out_bps ?? 0 },
          ]
          return next.length > MAX_POINTS ? next.slice(next.length - MAX_POINTS) : next
        })
      }
    }

    return () => {
      ws.close()
    }
  }, [sessionId])

  return { points, error, connected, clear }
}
