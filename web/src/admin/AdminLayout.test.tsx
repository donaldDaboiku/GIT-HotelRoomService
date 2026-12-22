import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { AdminLayout } from './AdminLayout'

describe('AdminLayout', () => {
  afterEach(() => { cleanup() })

  it('keeps room management reachable on a small screen', () => {
    render(<MemoryRouter><AdminLayout /></MemoryRouter>)
    expect(screen.getByRole('navigation', { name: 'Administration' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Rooms' })).toBeTruthy()
  })
})
