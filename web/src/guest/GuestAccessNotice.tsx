import type { GuestAccessKind } from '../lib/qr'

const copy: Record<GuestAccessKind, { title: string; body: string }> = {
  invalid: {
    title: 'This QR code is not valid',
    body: 'Check the card in your room and scan it again. If it still fails, contact reception.',
  },
  revoked: {
    title: 'This QR code is no longer active',
    body: 'The hotel has replaced or turned off this room code. Ask reception for the current card.',
  },
  expired: {
    title: 'Your guest session has ended',
    body: 'Scan the QR code in your room again to continue. You do not need an account.',
  },
  error: {
    title: 'The guest portal could not be opened',
    body: 'Please try scanning the room QR code again in a moment.',
  },
}

export function GuestAccessNotice({ kind }: { kind: GuestAccessKind }) {
  const text = copy[kind]
  return (
    <section className="card" role="alert">
      <h1>{text.title}</h1>
      <p>{text.body}</p>
    </section>
  )
}
