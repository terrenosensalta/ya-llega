import { useState } from 'react'
import { CreditCard, ExternalLink } from 'lucide-react'

export default function CardBalance() {
  const [cards, setCards] = useState<{ id: string; alias: string; number: string }[]>([])
  const [newAlias, setNewAlias] = useState('')
  const [newNumber, setNewNumber] = useState('')

  const handleAddCard = () => {
    if (newNumber.length >= 7) {
      setCards([...cards, {
        id: Date.now().toString(),
        alias: newAlias || `Tarjeta ${cards.length + 1}`,
        number: newNumber
      }])
      setNewAlias('')
      setNewNumber('')
    }
  }

  return (
    <div>
      <h1>💳 Saldo de tu tarjeta</h1>
      
      <div className="card">
        <h2>Mis tarjetas ({cards.length})</h2>
        {cards.map(card => (
          <div key={card.id} style={{ padding: '1rem', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <CreditCard size={20} />
              <div>
                <div style={{ fontWeight: 800 }}>{card.alias}</div>
                <div style={{ color: 'var(--ink-3)', fontSize: '0.9rem' }}>{card.number}</div>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Agregar tarjeta</h2>
        <input
          type="text"
          placeholder="Número de tarjeta"
          value={newNumber}
          onChange={(e) => setNewNumber(e.target.value.replace(/\D/g, ''))}
          style={{ width: '100%', padding: '0.5rem', marginBottom: '0.5rem' }}
        />
        <input
          type="text"
          placeholder="Nombre (Ej: Mía, Mamá)"
          value={newAlias}
          onChange={(e) => setNewAlias(e.target.value)}
          style={{ width: '100%', padding: '0.5rem', marginBottom: '0.5rem' }}
        />
        <button onClick={handleAddCard} className="btn-primary">
          Guardar tarjeta
        </button>
      </div>

      <a href="https://salta.miredbus.com.ar" target="_blank" rel="noopener" style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '1rem',
        textDecoration: 'none',
        color: 'var(--blue)'
      }}>
        <ExternalLink size={18} />
        Ver saldo en Red Bus Salta
      </a>
    </div>
  )
}
