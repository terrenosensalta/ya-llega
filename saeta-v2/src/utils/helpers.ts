export const formatTime = (minutes: number): string => {
  if (minutes <= 1) return '¡Llega ya!'
  if (minutes >= 60) return 'Más de 1 hora'
  return `${minutes} min`
}

export const getDistanceInMeters = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
  const R = 6371000
  const rad = Math.PI / 180
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad)
  const y = (lat2 - lat1) * rad
  return Math.sqrt(x * x + y * y) * R
}
