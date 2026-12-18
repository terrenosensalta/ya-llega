export interface BusLine {
  id: string
  code: string
  name: string
  color: string
}

export interface BusStop {
  id: string
  name: string
  lat: number
  lon: number
}

export interface LiveBus {
  id: string
  line: string
  lat: number
  lon: number
  minutesToStop: number
  status: 'on_time' | 'arriving' | 'delayed'
}
