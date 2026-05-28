export type DeviceType = 'standard' | 'zte_bng'
export type SnmpVersion = '1' | '2c'

export interface Device {
  id: string
  name: string
  host: string
  community: string
  version: SnmpVersion
  device_type: DeviceType
  port: number
  ssh_user?: string | null
  ssh_password?: string | null
}

export interface Target {
  index: string
  name: string
  description: string
  mac?: string
  vlan?: string
}

export interface MetricPoint {
  timestamp: number
  in_bps: number
  out_bps: number
}

export interface WsMessage {
  type: 'metric' | 'error'
  timestamp?: number
  in_bps?: number
  out_bps?: number
  message?: string
}
