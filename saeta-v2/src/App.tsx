import { useState, useEffect } from 'react'
import BusCard from './components/BusCard'
import LiveMap from './components/LiveMap'
import CardBalance from './components/CardBalance'

export default function App() {
  const [selectedTab, setSelectedTab] = useState<'home' | 'map' | 'balance'>('home')
  const [line, setLine] = useState('saeta-1a')

  return (
    <main>
      <div className="tabs">
        <button 
          onClick={() => setSelectedTab('home')}
          className={selectedTab === 'home' ? 'active' : ''}
        >
          🚌 Mi colectivo
        </button>
        <button 
          onClick={() => setSelectedTab('map')}
          className={selectedTab === 'map' ? 'active' : ''}
        >
          🗺️ Mapa
        </button>
        <button 
          onClick={() => setSelectedTab('balance')}
          className={selectedTab === 'balance' ? 'active' : ''}
        >
          💳 Saldo
        </button>
      </div>

      {selectedTab === 'home' && <BusCard line={line} />}
      {selectedTab === 'map' && <LiveMap line={line} />}
      {selectedTab === 'balance' && <CardBalance />}
    </main>
  )
}
