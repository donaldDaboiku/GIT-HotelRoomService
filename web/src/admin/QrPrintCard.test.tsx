import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { QrPrintCard } from './QrPrintCard'

describe('QrPrintCard', () => {
  afterEach(() => { cleanup() })

  it('shows the hotel name, logo, QR code, and address', () => {
    render(
      <QrPrintCard
        hotel={{ name: 'Aurora Suites Lagos', logo_url: '/logos/aurora.png', address: 'Lagos, Nigeria' }}
        roomNumber="101"
        svgUrl="blob:qr"
      />,
    )

    expect(screen.getByRole('heading', { name: 'Aurora Suites Lagos' })).toBeTruthy()
    expect(screen.getByText('Lagos, Nigeria')).toBeTruthy()
    expect(screen.getByAltText('QR code for room 101. Scan to request a service.')).toBeTruthy()
    expect(document.querySelector('.print-logo')?.getAttribute('src')).toBe('/logos/aurora.png')
  })
})
