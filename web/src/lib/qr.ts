export type GuestAccessKind = 'invalid' | 'revoked' | 'expired' | 'error'

export function guestAccessKind(status: number, message: string, code?: string): GuestAccessKind {
  if (code === 'qr_invalid' || message === 'Room link not found.') return 'invalid'
  if (code === 'qr_revoked' || message === 'This room link is no longer active.') return 'revoked'
  if (code === 'session_expired' || code === 'session_revoked' || code === 'session_invalid' || status === 401) return 'expired'
  return 'error'
}

export function qrStatusLabel(active: boolean, hasQr: boolean): string {
  if (!active) return 'Room inactive'
  if (!hasQr) return 'QR missing'
  return 'QR active'
}

export function confirmQrAction(action: 'reissue' | 'revoke' | 'sessions' | 'deactivate' | 'bulk'): string {
  if (action === 'reissue') {
    return 'Replace this QR code? The printed card will stop working and current guest sessions for this room will end.'
  }
  if (action === 'revoke') {
    return 'Deactivate this QR code? Guests cannot open a new session until you issue a new code.'
  }
  if (action === 'sessions') {
    return 'End all current guest sessions for this room?'
  }
  if (action === 'deactivate') {
    return 'Deactivate this room? Guests will not be able to use its QR code.'
  }
  return 'Generate QR codes for every room that does not have an active code?'
}
