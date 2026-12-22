import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, staffToken } from '../api/client'
import { Empty, Notice } from '../components/ui'
import { confirmQrAction, qrStatusLabel } from '../lib/qr'

type RoomRow = {
  id: number
  number: string
  floor: string | null
  room_type: string | null
  is_active: boolean
  qr: { public_code: string; url: string; status: string } | null
}

type Meta = { current_page: number; last_page: number; total: number }
type HistoryRow = { id: number; status: string; public_code: string; created_at: string | null; revoked_at: string | null }
type Confirm = { id?: number; action: 'reissue' | 'revoke' | 'sessions' | 'deactivate' | 'bulk'; room?: RoomRow }

export function RoomsPage() {
  const [rooms, setRooms] = useState<RoomRow[]>([])
  const [meta, setMeta] = useState<Meta | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [qr, setQr] = useState('')
  const [page, setPage] = useState(1)
  const [preview, setPreview] = useState<{ id: number; url: string } | null>(null)
  const [history, setHistory] = useState<{ room: RoomRow; rows: HistoryRow[] } | null>(null)
  const [editing, setEditing] = useState<RoomRow | null>(null)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  function query(nextPage = page) {
    const params = new URLSearchParams()
    if (q.trim()) params.set('q', q.trim())
    if (status) params.set('status', status)
    if (qr) params.set('qr', qr)
    params.set('page', String(nextPage))
    return params.toString()
  }

  function load(nextPage = page) {
    setLoading(true)
    api<{ data: RoomRow[]; meta: Meta }>(`/admin/rooms?${query(nextPage)}`, { token: staffToken() })
      .then((body) => {
        setRooms(body.data)
        setMeta(body.meta)
      })
      .catch(setError)
      .finally(() => setLoading(false))
  }

  useEffect(() => { load(page) }, [page])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const formEl = event.currentTarget
    const form = new FormData(formEl)
    setBusy(true)
    setError(null)
    try {
      await api('/admin/rooms', {
        method: 'POST',
        token: staffToken(),
        body: JSON.stringify({
          number: form.get('number'),
          floor: form.get('floor'),
          room_type: form.get('room_type'),
          is_active: true,
        }),
      })
      formEl.reset()
      setNotice('Room created and QR code generated.')
      load(1)
      setPage(1)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  async function saveEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing || busy) return
    const form = new FormData(event.currentTarget)
    const nextActive = form.get('is_active') === 'on'
    if (editing.is_active && !nextActive && !window.confirm(confirmQrAction('deactivate'))) return
    setBusy(true)
    try {
      await api(`/admin/rooms/${editing.id}`, {
        method: 'PATCH',
        token: staffToken(),
        body: JSON.stringify({
          number: form.get('number'),
          floor: form.get('floor'),
          room_type: form.get('room_type'),
          is_active: nextActive,
        }),
      })
      setEditing(null)
      setNotice('Room updated.')
      load()
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  async function runConfirm() {
    if (!confirm || busy) return
    setBusy(true)
    setError(null)
    try {
      if (confirm.action === 'bulk') {
        const body = await api<{ data: { issued: number; remaining: number } }>('/admin/rooms/qr-codes/generate', {
          method: 'POST',
          token: staffToken(),
        })
        setNotice(`Generated ${body.data.issued} QR code${body.data.issued === 1 ? '' : 's'}.`)
      } else if (confirm.id && confirm.action === 'sessions') {
        await api(`/admin/rooms/${confirm.id}/sessions/revoke`, { method: 'POST', token: staffToken() })
        setNotice('Guest sessions for this room were ended.')
      } else if (confirm.id) {
        await api(`/admin/rooms/${confirm.id}/qr-code`, {
          method: 'POST',
          token: staffToken(),
          body: JSON.stringify({ action: confirm.action }),
        })
        setNotice(confirm.action === 'reissue' ? 'A new QR code was issued.' : 'The QR code was deactivated.')
      }
      setConfirm(null)
      load()
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  async function download(id: number, number: string) {
    const response = await fetch(`/api/v1/admin/rooms/${id}/qr-code.png`, {
      headers: { Authorization: `Bearer ${staffToken() ?? ''}` },
    })
    if (!response.ok) {
      setError(new Error('This room has no active QR code.'))
      return
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `room-${number}.png`
    link.click()
    URL.revokeObjectURL(url)
  }

  async function downloadZip() {
    const response = await fetch('/api/v1/admin/rooms/qr-codes.zip', {
      headers: { Authorization: `Bearer ${staffToken() ?? ''}` },
    })
    if (!response.ok) {
      setError(new Error('No active QR codes are available to download.'))
      return
    }
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'room-qr-codes.zip'
    link.click()
    URL.revokeObjectURL(url)
  }

  async function showPreview(room: RoomRow) {
    const response = await fetch(`/api/v1/admin/rooms/${room.id}/qr-code.svg`, {
      headers: { Authorization: `Bearer ${staffToken() ?? ''}`, Accept: 'image/svg+xml' },
    })
    if (!response.ok) {
      setError(new Error('This room has no active QR code.'))
      return
    }
    const svg = await response.text()
    if (preview?.url) URL.revokeObjectURL(preview.url)
    setPreview({ id: room.id, url: URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })) })
  }

  async function showHistory(room: RoomRow) {
    try {
      const body = await api<{ data: HistoryRow[] }>(`/admin/rooms/${room.id}/qr-history`, { token: staffToken() })
      setHistory({ room, rows: body.data })
    } catch (reason) {
      setError(reason)
    }
  }

  return (
    <div className="stack">
      <form className="card" onSubmit={(event) => void create(event)}>
        <h2>Add a room</h2>
        <Notice error={error} />
        {notice ? <p className="notice" role="status">{notice}</p> : null}
        <label className="field"><span>Room number</span><input name="number" required /></label>
        <label className="field"><span>Floor</span><input name="floor" /></label>
        <label className="field"><span>Type</span><input name="room_type" /></label>
        <button className="btn btn-primary" type="submit" disabled={busy}>Create room and QR code</button>
      </form>

      <section className="card">
        <h2>Find rooms</h2>
        <label className="field"><span>Search</span><input value={q} onChange={(event) => setQ(event.target.value)} /></label>
        <label className="field">
          <span>Room status</span>
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All rooms</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
        <label className="field">
          <span>QR status</span>
          <select value={qr} onChange={(event) => setQr(event.target.value)}>
            <option value="">All QR codes</option>
            <option value="active">Active QR</option>
            <option value="missing">Missing QR</option>
          </select>
        </label>
        <div className="actions">
          <button className="btn" type="button" onClick={() => { setPage(1); load(1) }}>Apply filters</button>
          <button className="btn" type="button" onClick={() => setConfirm({ action: 'bulk' })}>Generate missing QR codes</button>
          <button className="btn" type="button" onClick={() => void downloadZip()}>Download all PNGs</button>
          <Link className="btn" to="/admin/rooms/print-all">Print all cards</Link>
        </div>
      </section>

      {confirm ? (
        <section className="card" role="dialog" aria-labelledby="qr-confirm-title">
          <h2 id="qr-confirm-title">Please confirm</h2>
          <p>{confirmQrAction(confirm.action)}</p>
          <div className="actions">
            <button className="btn btn-danger" type="button" disabled={busy} onClick={() => void runConfirm()}>Confirm</button>
            <button className="btn btn-ghost" type="button" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </section>
      ) : null}

      {preview ? (
        <section className="card">
          <h2>QR preview</h2>
          <img src={preview.url} alt="Room QR code preview" width={240} height={240} />
          <button className="btn btn-ghost" type="button" onClick={() => setPreview(null)}>Close preview</button>
        </section>
      ) : null}

      {history ? (
        <section className="card">
          <h2>QR history for room {history.room.number}</h2>
          {history.rows.length === 0 ? <Empty>No QR codes have been issued yet.</Empty> : (
            <ul>
              {history.rows.map((row) => (
                <li key={row.id}>{row.status} · {row.created_at ?? 'unknown'}{row.revoked_at ? ` · revoked ${row.revoked_at}` : ''}</li>
              ))}
            </ul>
          )}
          <button className="btn btn-ghost" type="button" onClick={() => setHistory(null)}>Close history</button>
        </section>
      ) : null}

      {editing ? (
        <form className="card" onSubmit={(event) => void saveEdit(event)}>
          <h2>Edit room {editing.number}</h2>
          <label className="field"><span>Room number</span><input name="number" defaultValue={editing.number} required /></label>
          <label className="field"><span>Floor</span><input name="floor" defaultValue={editing.floor ?? ''} /></label>
          <label className="field"><span>Type</span><input name="room_type" defaultValue={editing.room_type ?? ''} /></label>
          <label className="row"><input name="is_active" type="checkbox" defaultChecked={editing.is_active} /> Active</label>
          <div className="actions">
            <button className="btn btn-primary" type="submit" disabled={busy}>Save room</button>
            <button className="btn btn-ghost" type="button" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </form>
      ) : null}

      {loading ? <p>Loading rooms…</p> : null}
      {!loading && rooms.length === 0 ? <Empty>No rooms match this search.</Empty> : null}
      {rooms.map((room) => (
        <article key={room.id} className="card">
          <h2>Room {room.number}</h2>
          <p className="muted">{room.floor ? `Floor ${room.floor}` : 'No floor'} · {room.room_type || 'Room'} · {room.is_active ? 'Active' : 'Inactive'}</p>
          <p className={room.qr && room.is_active ? 'pill pill-ok' : 'pill pill-bad'}>{qrStatusLabel(room.is_active, room.qr !== null)}</p>
          {room.qr ? <p>{room.qr.url}</p> : <p className="pill pill-bad">QR revoked</p>}
          <div className="actions">
            <button className="btn" type="button" onClick={() => setEditing(room)}>Edit</button>
            {room.qr ? <button className="btn" type="button" onClick={() => void showPreview(room)}>Preview</button> : null}
            {room.qr ? <Link className="btn" to={`/admin/rooms/${room.id}/print`}>Print card</Link> : null}
            {room.qr ? <button className="btn" type="button" onClick={() => void download(room.id, room.number)}>Download PNG</button> : null}
            {!room.qr ? <button className="btn" type="button" onClick={() => void api(`/admin/rooms/${room.id}/qr-code`, { method: 'POST', token: staffToken(), body: JSON.stringify({ action: 'issue' }) }).then(() => load()).catch(setError)}>Issue QR</button> : null}
            {room.qr ? <button className="btn" type="button" onClick={() => setConfirm({ id: room.id, action: 'reissue', room })}>Reissue</button> : null}
            {room.qr ? <button className="btn btn-ghost" type="button" onClick={() => setConfirm({ id: room.id, action: 'revoke', room })}>Revoke</button> : null}
            <button className="btn btn-ghost" type="button" onClick={() => setConfirm({ id: room.id, action: 'sessions', room })}>End guest sessions</button>
            <button className="btn btn-ghost" type="button" onClick={() => void showHistory(room)}>QR history</button>
          </div>
        </article>
      ))}
      {meta && meta.last_page > 1 ? (
        <div className="actions">
          <button className="btn" type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          <span>Page {meta.current_page} of {meta.last_page}</span>
          <button className="btn" type="button" disabled={page >= meta.last_page} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      ) : null}
    </div>
  )
}
