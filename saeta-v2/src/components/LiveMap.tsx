import { useEffect } from 'react'

export default function LiveMap({ line }: { line: string }) {
  useEffect(() => {
    // Inicializar mapa con Leaflet
  }, [])

  return (
    <div id="map" style={{ height: '500px', borderRadius: '1.25rem' }}>
      Mapa de {line}
    </div>
  )
}
