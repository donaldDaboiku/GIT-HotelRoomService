import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useParams } from 'react-router-dom'
import { ApiError, api } from '../api/client'
import { t } from '../i18n/en'
import { guestAccessKind, type GuestAccessKind } from '../lib/qr'
import { GuestAccessNotice } from './GuestAccessNotice'

export type Place = {
  hotel: {
    name: string
    logo_url: string | null
    welcome_message: string | null
    guest_info: string | null
    contact_phone: string | null
    currency: string
    timezone: string
    service_hours: Record<string, { open?: string; close?: string; closed?: boolean }>
    service_open: boolean
    service_charge_label: string
    tax_label: string
    payment_methods: string[]
  }
  room: { number: string; floor: string | null; room_type: string | null }
}

type GuestState = { token: string; place: Place }

const GuestContext = createContext<GuestState | null>(null)

export function useGuest(): GuestState {
  const value = useContext(GuestContext)
  if (!value) throw new Error('Guest session is missing.')
  return value
}

function storageKey(hotel: string, room: string): string {
  return `git.guest.${hotel}.${room}`
}

export function GuestLayout() {
  const { hotelCode = '', roomCode = '' } = useParams()
  const [state, setState] = useState<GuestState | null>(null)
  const [kind, setKind] = useState<GuestAccessKind | null>(null)
  const [loading, setLoading] = useState(true)
  const sessionOpen = useRef(false)

  useEffect(() => {
    let cancelled = false
    sessionOpen.current = false
    const key = storageKey(hotelCode, roomCode)

    async function openSession() {
      const created = await api<{ data: Place & { token: string } }>('/guest/sessions', {
        method: 'POST',
        body: JSON.stringify({ hotel_code: hotelCode, room_code: roomCode }),
      })
      localStorage.setItem(key, created.data.token)
      if (!cancelled) {
        sessionOpen.current = true
        setState({ token: created.data.token, place: created.data })
        setKind(null)
      }
    }

    async function open() {
      setLoading(true)
      setKind(null)
      const stored = localStorage.getItem(key)
      if (stored) {
        try {
          const context = await api<{ data: Place }>('/guest/context', { token: stored, guest: true })
          if (!cancelled) {
            sessionOpen.current = true
            setState({ token: stored, place: context.data })
          }
          return
        } catch (reason) {
          if (!(reason instanceof ApiError) || (reason.status !== 401 && reason.status !== 404)) {
            if (!cancelled) setKind(reason instanceof ApiError ? guestAccessKind(reason.status, reason.message, reason.code) : 'error')
            return
          }
          localStorage.removeItem(key)
          if (reason.status === 404) {
            if (!cancelled) setKind(guestAccessKind(reason.status, reason.message, reason.code))
            return
          }
        }
      }
      try {
        await openSession()
      } catch (reason) {
        if (!cancelled) {
          setKind(reason instanceof ApiError ? guestAccessKind(reason.status, reason.message, reason.code) : 'error')
        }
      }
    }

    function onExpired() {
      if (!sessionOpen.current) return
      sessionOpen.current = false
      localStorage.removeItem(key)
      setState(null)
      setKind('expired')
    }

    void open().finally(() => {
      if (!cancelled) setLoading(false)
    })
    window.addEventListener('git:guest-expired', onExpired)
    return () => {
      cancelled = true
      window.removeEventListener('git:guest-expired', onExpired)
    }
  }, [hotelCode, roomCode])

  const base = `/h/${hotelCode}/r/${roomCode}`

  return (
    <div className={`app${state ? ' guest-app' : ''}`}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="guest-wrap topbar">
        <Link className="brand" to={base}>
          {state?.place.hotel.logo_url
            ? <img src={state.place.hotel.logo_url} alt="" />
            : <span className="mark">G</span>}
          <span>
            <strong>{state?.place.hotel.name ?? 'GPIT Guest Services'}</strong>
            <span>{state ? `Room ${state.place.room.number}` : t('scanTitle')}</span>
          </span>
        </Link>
      </header>
      <main id="main" className="guest-wrap">
        {kind ? <GuestAccessNotice kind={kind} /> : null}
        {kind === 'expired' ? (
          <button className="btn btn-primary" type="button" onClick={() => window.location.reload()}>
            Scan again
          </button>
        ) : null}
        {loading && !state && !kind ? <p>{t('loading')}…</p> : null}
        {state ? <GuestContext.Provider value={state}><Outlet /></GuestContext.Provider> : null}
      </main>
      {state ? (
        <nav className="guest-dock" aria-label="Guest">
          <NavLink to={base} end>Home</NavLink>
          <NavLink to={`${base}/menu`}>Food</NavLink>
          <NavLink to={`${base}/services`}>Services</NavLink>
          <NavLink to={`${base}/requests`}>Requests</NavLink>
        </nav>
      ) : null}
    </div>
  )
}
