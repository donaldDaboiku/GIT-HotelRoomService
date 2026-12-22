import { describe, expect, it } from 'vitest'
import { confirmQrAction, guestAccessKind, qrStatusLabel } from './qr'

describe('guestAccessKind', () => {
  it('maps invalid, revoked, and expired guest access', () => {
    expect(guestAccessKind(404, 'Room link not found.', 'qr_invalid')).toBe('invalid')
    expect(guestAccessKind(404, 'This room link is no longer active.', 'qr_revoked')).toBe('revoked')
    expect(guestAccessKind(401, 'Guest session is missing or invalid.', 'session_expired')).toBe('expired')
    expect(guestAccessKind(500, 'The server could not complete that request.')).toBe('error')
  })
})

describe('qrStatusLabel', () => {
  it('shows room and QR state', () => {
    expect(qrStatusLabel(true, true)).toBe('QR active')
    expect(qrStatusLabel(true, false)).toBe('QR missing')
    expect(qrStatusLabel(false, true)).toBe('Room inactive')
  })
})

describe('confirmQrAction', () => {
  it('asks before security-sensitive QR actions', () => {
    expect(confirmQrAction('reissue')).toContain('printed card will stop working')
    expect(confirmQrAction('revoke')).toContain('Deactivate this QR code')
    expect(confirmQrAction('bulk')).toContain('does not have an active code')
  })
})
