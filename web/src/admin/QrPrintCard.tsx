type Hotel = { name: string; logo_url: string | null; address: string | null }

export function QrPrintCard({
  hotel,
  roomNumber,
  svgUrl,
}: {
  hotel: Hotel | null
  roomNumber: string
  svgUrl: string
}) {
  return (
    <article className="print-sheet">
      <p className="eyebrow">GPIT Guest Services</p>
      {hotel?.logo_url ? <img className="print-logo" src={hotel.logo_url} alt="" /> : null}
      <h1>{hotel?.name ?? ''}</h1>
      <p className="print-room">Room {roomNumber}</p>
      {svgUrl ? <img src={svgUrl} alt={`QR code for room ${roomNumber}. Scan to request a service.`} width={280} height={280} /> : <p>Loading QR code…</p>}
      {hotel?.address ? <p className="print-address">{hotel.address}</p> : null}
      <h2>SCAN TO REQUEST A SERVICE</h2>
      <p className="muted">Point your phone camera at this code. No app and no account are required.</p>
    </article>
  )
}
