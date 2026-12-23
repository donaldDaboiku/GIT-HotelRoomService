import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { RoomsPage } from './RoomsPage'

const room = {
  id: 9,
  number: '101',
  floor: '1',
  room_type: 'Deluxe',
  is_active: true,
  qr: { public_code: 'abc', url: 'https://hotel.example/h/aurora/r/abc', status: 'active' },
}

function json(data: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } }))
}

function memoryStorage() {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value) },
    removeItem: (key: string) => { store.delete(key) },
    clear: () => { store.clear() },
  }
}

describe('RoomsPage', () => {
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('shows loading, QR preview, and regeneration confirmation', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem('git.staff.token', 'staff-token')
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/admin/rooms?')) {
        return json({ data: [room], meta: { current_page: 1, last_page: 1, total: 1 } })
      }
      if (url.includes('/qr-code.svg')) {
        return new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', { status: 200, headers: { 'Content-Type': 'image/svg+xml' } })
      }
      return json({ message: 'unexpected' }, 500)
    })
    vi.stubGlobal('fetch', fetchMock)

    render(<MemoryRouter><RoomsPage /></MemoryRouter>)
    expect(screen.getByText('Loading rooms…')).toBeTruthy()
    expect(await screen.findByText('Room 101')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Preview' }))
    expect(await screen.findByAltText('Room QR code preview')).toBeTruthy()

    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reissue' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText(/printed card will stop working/)).toBeTruthy()
  })

  it('shows an error when rooms cannot be loaded', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem('git.staff.token', 'staff-token')
    vi.stubGlobal('fetch', vi.fn(async () => json({ message: 'Hotel rooms are unavailable.' }, 500)))
    render(<MemoryRouter><RoomsPage /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Hotel rooms are unavailable.')
  })

  it('downloads a PNG and starts bulk generation after confirmation', async () => {
    vi.stubGlobal('localStorage', memoryStorage())
    localStorage.setItem('git.staff.token', 'staff-token')
    const click = vi.fn()
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/admin/rooms?')) {
        return json({ data: [room], meta: { current_page: 1, last_page: 1, total: 1 } })
      }
      if (url.includes('/qr-code.png')) {
        return new Response(new Blob(['png']), { status: 200 })
      }
      if (url.includes('/qr-codes/generate') && init?.method === 'POST') {
        return json({ data: { issued: 2, remaining: 0 } })
      }
      return json({ message: 'unexpected' }, 500)
    }))
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:qr', revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(click)

    render(<MemoryRouter><RoomsPage /></MemoryRouter>)
    expect(await screen.findByText('Room 101')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.click(screen.getByRole('button', { name: 'Download PNG' }))
    await waitFor(() => expect(click).toHaveBeenCalled())

    await userEvent.click(screen.getByRole('button', { name: 'Generate missing QR codes' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }))
    expect(await screen.findByText('Generated 2 QR codes.')).toBeTruthy()
  })
})
