import { useEffect, useState } from 'react'
import { api, staffToken } from '../api/client'
import { Empty, Notice } from '../components/ui'

type Hotel = { name: string; logo_url: string | null }
type RoomRow = { id: number; number: string; qr: { url: string } | null }
type Card = { id: number; number: string; svgUrl: string }

export function BulkPrintPage() {
  const [hotel, setHotel] = useState<Hotel | null>(null)
  const [cards, setCards] = useState<Card[]>([])
  const [error, setError] = useState<unknown>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const urls: string[] = []
    async function load() {
      try {
        const hotelBody = await api<{ data: Hotel }>('/admin/hotel', { token: staffToken() })
        setHotel(hotelBody.data)
        const rooms: RoomRow[] = []
        let page = 1
        let last = 1
        do {
          const body = await api<{ data: RoomRow[]; meta: { last_page: number } }>(`/admin/rooms?qr=active&per_page=100&page=${page}`, { token: staffToken() })
          rooms.push(...body.data)
          last = body.meta.last_page
          page += 1
        } while (page <= last)

        const next: Card[] = []
        for (const room of rooms) {
          if (!room.qr) continue
          const response = await fetch(`/api/v1/admin/rooms/${room.id}/qr-code.svg`, {
            headers: { Authorization: `Bearer ${staffToken() ?? ''}`, Accept: 'image/svg+xml' },
          })
          if (!response.ok) continue
          const svg = await response.text()
          const svgUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
          urls.push(svgUrl)
          next.push({ id: room.id, number: room.number, svgUrl })
        }
        setCards(next)
      } catch (reason) {
        setError(reason)
      } finally {
        setLoading(false)
      }
    }
    void load()
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  return (
    <div>
      <p className="no-print"><button className="btn btn-primary" type="button" onClick={() => window.print()}>Print or save PDF</button></p>
      <Notice error={error} />
      {loading ? <p className="no-print">Loading QR cards…</p> : null}
      {!loading && cards.length === 0 ? <Empty>No active room QR codes to print.</Empty> : null}
      <div className="print-grid">
        {cards.map((card) => (
          <article key={card.id} className="print-sheet">
            <p className="eyebrow">GPIT Guest Services</p>
            {hotel?.logo_url ? <img className="print-logo" src={hotel.logo_url} alt="" /> : null}
            <h1>{hotel?.name ?? ''}</h1>
            <p className="print-room">Room {card.number}</p>
            <img src={card.svgUrl} alt={`QR code for room ${card.number}`} width={240} height={240} />
            <h2>SCAN TO REQUEST A SERVICE</h2>
            <p className="muted">Point your phone camera at this code. No app and no account are required.</p>
          </article>
        ))}
      </div>
    </div>
  )
}
