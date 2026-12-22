import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, staffToken } from '../api/client'
import { Notice } from '../components/ui'

type Hotel = { name: string; logo_url: string | null }
type Room = { number: string }

export function PrintPage() {
  const { id = '' } = useParams()
  const [svgUrl, setSvgUrl] = useState('')
  const [hotel, setHotel] = useState<Hotel | null>(null)
  const [room, setRoom] = useState<Room | null>(null)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let objectUrl = ''
    api<{ data: Hotel }>('/admin/hotel', { token: staffToken() })
      .then((body) => setHotel(body.data))
      .catch(setError)
    api<{ data: Room }>(`/admin/rooms/${id}`, { token: staffToken() })
      .then((body) => setRoom(body.data))
      .catch(setError)
    fetch(`/api/v1/admin/rooms/${id}/qr-code.svg`, {
      headers: { Authorization: `Bearer ${staffToken() ?? ''}`, Accept: 'image/svg+xml' },
    }).then(async (response) => {
      if (!response.ok) throw new Error('This room has no active QR code.')
      const svg = await response.text()
      if (!svg.includes('<svg')) throw new Error('The QR image was not valid.')
      objectUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
      setSvgUrl(objectUrl)
    }).catch(setError)

    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [id])

  return (
    <div>
      <p className="no-print"><button className="btn btn-primary" type="button" onClick={() => window.print()}>Print or save PDF</button></p>
      <Notice error={error} />
      <article className="print-sheet">
        <p className="eyebrow">GPIT Guest Services</p>
        {hotel?.logo_url ? <img className="print-logo" src={hotel.logo_url} alt="" /> : null}
        <h1>{hotel?.name ?? ''}</h1>
        <p className="print-room">Room {room?.number ?? ''}</p>
        {svgUrl ? <img src={svgUrl} alt="Room QR code. Scan to request a service." width={280} height={280} /> : <p>Loading QR code…</p>}
        <h2>SCAN TO REQUEST A SERVICE</h2>
        <p className="muted">Point your phone camera at this code. No app and no account are required.</p>
      </article>
    </div>
  )
}
