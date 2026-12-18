export default function BusCard({ line }: { line: string }) {
  return (
    <div className="card">
      <h2>Línea {line}</h2>
      <p>Próximo colectivo en 5 minutos</p>
    </div>
  )
}
