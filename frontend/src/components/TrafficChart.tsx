import { useRef, useEffect, useCallback } from 'react'
import ReactECharts from 'echarts-for-react'
import type { MetricPoint } from '../types'

interface Props {
  points: MetricPoint[]
  label: string
  connected: boolean
  deviceType: string
}

function fmtBps(v: number): string {
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)} Gbps`
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)} Mbps`
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)} kbps`
  return `${v.toFixed(0)} bps`
}

const IN_COLOR = '#34d399'   // green  – In / Upload
const OUT_COLOR = '#f472b6'  // pink   – Out / Download

export function TrafficChart({ points, label, connected, deviceType }: Props) {
  const chartRef = useRef<ReactECharts>(null)

  const isZte = deviceType === 'zte_bng'
  const inLabel = isZte ? 'Upload' : 'In'
  const outLabel = isZte ? 'Download' : 'Out'

  const getOption = useCallback(
    () => ({
      animation: false,
      backgroundColor: 'transparent',
      grid: { left: 80, right: 24, top: 16, bottom: 40 },
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#1e293b',
        borderColor: '#334155',
        textStyle: { color: '#f1f5f9', fontSize: 12 },
        formatter: (params: unknown[]) => {
          const p = params as Array<{ seriesName: string; value: [number, number] }>
          if (!p.length) return ''
          const d = new Date(p[0].value[0])
          const time = d.toLocaleTimeString('pt-BR')
          return [
            `<span style="color:#94a3b8;font-size:11px">${time}</span>`,
            ...p.map(
              (s) =>
                `<span style="color:${s.seriesName === inLabel ? IN_COLOR : OUT_COLOR}">■</span> ${s.seriesName}: <b>${fmtBps(s.value[1])}</b>`,
            ),
          ].join('<br/>')
        },
      },
      xAxis: {
        type: 'time',
        splitLine: { show: false },
        axisLine: { lineStyle: { color: '#334155' } },
        axisLabel: { color: '#64748b', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        splitLine: { lineStyle: { color: '#1e293b' } },
        axisLine: { show: false },
        axisLabel: { color: '#64748b', fontSize: 11, formatter: fmtBps },
      },
      legend: {
        top: 0,
        right: 24,
        textStyle: { color: '#94a3b8', fontSize: 12 },
      },
      series: [
        {
          name: inLabel,
          type: 'line',
          data: points.map((p) => [p.timestamp * 1000, p.in_bps]),
          smooth: true,
          symbol: 'none',
          lineStyle: { color: IN_COLOR, width: 2 },
          areaStyle: { color: IN_COLOR, opacity: 0.08 },
        },
        {
          name: outLabel,
          type: 'line',
          data: points.map((p) => [p.timestamp * 1000, p.out_bps]),
          smooth: true,
          symbol: 'none',
          lineStyle: { color: OUT_COLOR, width: 2 },
          areaStyle: { color: OUT_COLOR, opacity: 0.08 },
        },
      ],
    }),
    [points, inLabel, outLabel],
  )

  useEffect(() => {
    chartRef.current?.getEchartsInstance().setOption(getOption(), false)
  }, [getOption])

  const last = points[points.length - 1]
  const maxIn = points.reduce((m, p) => Math.max(m, p.in_bps), 0)
  const maxOut = points.reduce((m, p) => Math.max(m, p.out_bps), 0)

  return (
    <div className="chart-panel">
      <div className="chart-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="chart-label">{label}</span>
          <span className={`status-dot ${connected ? 'online' : 'offline'}`} title={connected ? 'Conectado' : 'Desconectado'} />
        </div>
        {last && (
          <div className="chart-stats">
            <span style={{ color: IN_COLOR }}>↑ {fmtBps(last.in_bps)}</span>
            <span style={{ color: OUT_COLOR }}>↓ {fmtBps(last.out_bps)}</span>
            <span style={{ color: '#64748b' }}>max ↑ {fmtBps(maxIn)}</span>
            <span style={{ color: '#64748b' }}>max ↓ {fmtBps(maxOut)}</span>
          </div>
        )}
      </div>
      <ReactECharts
        ref={chartRef}
        option={getOption()}
        style={{ height: 320 }}
        opts={{ renderer: 'canvas' }}
        notMerge={false}
      />
    </div>
  )
}
