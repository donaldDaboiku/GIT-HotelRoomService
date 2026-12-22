import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { GuestAccessNotice } from './GuestAccessNotice'

describe('GuestAccessNotice', () => {
  afterEach(() => { cleanup() })

  it('shows the invalid QR page', () => {
    render(<GuestAccessNotice kind="invalid" />)
    expect(screen.getByRole('heading', { name: 'This QR code is not valid' })).toBeTruthy()
  })

  it('shows the revoked QR page', () => {
    render(<GuestAccessNotice kind="revoked" />)
    expect(screen.getByRole('heading', { name: 'This QR code is no longer active' })).toBeTruthy()
  })

  it('shows the expired session page', () => {
    render(<GuestAccessNotice kind="expired" />)
    expect(screen.getByRole('heading', { name: 'Your guest session has ended' })).toBeTruthy()
    expect(screen.getByText(/Scan the QR code in your room again/)).toBeTruthy()
  })
})
