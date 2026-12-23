import { useEffect, useState, type FormEvent } from 'react'
import { api, staffToken, type StaffUser } from '../api/client'
import { Modal } from '../components/Modal'
import { Notice } from '../components/ui'
import { formatMinor } from '../lib/money'

export function StaffAdminPage() {
  const [people, setPeople] = useState<StaffUser[]>([])
  const [departments, setDepartments] = useState<{ id: number; name: string }[]>([])
  const [error, setError] = useState<unknown>(null)
  const [creating, setCreating] = useState(false)

  function load() {
    Promise.all([
      api<{ data: StaffUser[] }>('/admin/staff', { token: staffToken() }),
      api<{ data: { id: number; name: string }[] }>('/staff/departments', { token: staffToken() }),
    ]).then(([staff, deps]) => {
      setPeople(staff.data)
      setDepartments(deps.data)
    }).catch(setError)
  }

  useEffect(() => { load() }, [])

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const department = form.get('department_id')
    try {
      await api('/admin/staff', {
        method: 'POST',
        token: staffToken(),
        body: JSON.stringify({
          name: form.get('name'),
          email: form.get('email'),
          password: form.get('password'),
          role: form.get('role'),
          department_id: department ? Number(department) : null,
        }),
      })
      event.currentTarget.reset()
      setCreating(false)
      load()
    } catch (reason) {
      setError(reason)
    }
  }

  async function status(id: number, next: string) {
    await api(`/admin/staff/${id}/status`, {
      method: 'POST',
      token: staffToken(),
      body: JSON.stringify({ status: next }),
    }).then(load).catch(setError)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Staff</h2>
          <p className="muted">{people.length} accounts</p>
        </div>
        <button className="btn btn-primary" type="button" onClick={() => setCreating(true)}>Add staff</button>
      </div>
      <Notice error={error} />
      <div className="list">
        {people.map((person) => (
          <article key={person.id} className="list-row">
            <div className="row">
              <div className="grow">
                <strong>{person.name}</strong>
                <p className="muted">{person.email} · {person.role_label} · {person.department?.name ?? 'No department'} · {person.status}</p>
              </div>
              {person.status === 'active'
                ? <button className="btn" type="button" onClick={() => void status(person.id, 'suspended')}>Suspend</button>
                : <button className="btn" type="button" onClick={() => void status(person.id, 'active')}>Activate</button>}
            </div>
          </article>
        ))}
      </div>
      {creating ? (
        <Modal title="New staff account" onClose={() => setCreating(false)}>
          <form onSubmit={(event) => void create(event)}>
            <label className="field"><span>Name</span><input name="name" required /></label>
            <label className="field"><span>Email</span><input name="email" type="email" required /></label>
            <label className="field"><span>Temporary password</span><input name="password" type="password" minLength={10} required /></label>
            <label className="field"><span>Role</span>
              <select name="role" defaultValue="service_staff">
                <option value="hotel_admin">Hotel administrator</option>
                <option value="receptionist">Receptionist</option>
                <option value="service_staff">Service staff</option>
                <option value="kitchen_staff">Kitchen staff</option>
              </select>
            </label>
            <label className="field"><span>Department</span>
              <select name="department_id">
                <option value="">None</option>
                {departments.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
              </select>
            </label>
            <button className="btn btn-primary" type="submit">Create account</button>
          </form>
        </Modal>
      ) : null}
    </div>
  )
}

type Report = {
  request_volume: { service: number; order: number; maintenance: number; total: number }
  average_acknowledgement_seconds: number | null
  average_completion_seconds: number | null
  overdue_rate: number
  overdue_count: number
  most_requested_services: { name: string; times: number }[]
  food_order_value_minor: number
  food_payments_received_minor: number
  food_refunds_minor: number
  food_unpaid_minor: number
  service_fee_value_minor: number
  service_fees_received_minor: number
  guest_satisfaction: { average_rating: number | null; responses: number }
  currency: string
  note: string
}

function minutes(seconds: number | null): string {
  if (seconds === null) return '—'
  return `${Math.round(seconds / 60)} min`
}

export function ReportsPage() {
  const [report, setReport] = useState<Report | null>(null)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [error, setError] = useState<unknown>(null)
  const [details, setDetails] = useState(false)

  function load(start = from, end = to) {
    const query = new URLSearchParams()
    if (start) query.set('from', start)
    if (end) query.set('to', end)
    const suffix = query.toString() ? `?${query}` : ''
    api<{ data: Report }>(`/admin/reports/requests${suffix}`, { token: staffToken() })
      .then((body) => setReport(body.data))
      .catch(setError)
  }

  useEffect(() => { load() }, [])

  async function csv() {
    const query = new URLSearchParams()
    if (from) query.set('from', from)
    if (to) query.set('to', to)
    const suffix = query.toString() ? `?${query}` : ''
    const response = await fetch(`/api/v1/admin/reports/requests.csv${suffix}`, {
      headers: { Authorization: `Bearer ${staffToken() ?? ''}` },
    })
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'guest-requests.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Reports</h2>
          <p className="muted">Filter a date range, then export the request list.</p>
        </div>
      </div>
      <form className="toolbar" onSubmit={(event) => { event.preventDefault(); load() }}>
        <label className="field"><span>From</span><input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
        <label className="field"><span>To</span><input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
        <button className="btn btn-navy" type="submit">Filter</button>
        <button className="btn" type="button" onClick={() => void csv()}>Export CSV</button>
      </form>
      <Notice error={error} />
      {report ? (
        <>
          <div className="grid stats">
            <article className="card stat"><span className="muted">Requests</span><strong>{report.request_volume.total}</strong></article>
            <article className="card stat"><span className="muted">Overdue</span><strong>{report.overdue_count}</strong></article>
            <article className="card stat"><span className="muted">Payments received</span><strong>{formatMinor(report.food_payments_received_minor, report.currency)}</strong></article>
            <article className="card stat"><span className="muted">Satisfaction</span><strong>{report.guest_satisfaction.average_rating ?? '—'}</strong></article>
          </div>
          <button className="btn" type="button" onClick={() => setDetails(true)}>Full report</button>
        </>
      ) : null}
      {details && report ? (
        <Modal title="Full report" onClose={() => setDetails(false)}>
          <p>{report.note}</p>
          <p>Requests {report.request_volume.total} · services {report.request_volume.service} · orders {report.request_volume.order} · maintenance {report.request_volume.maintenance}</p>
          <p>Average acknowledgement {minutes(report.average_acknowledgement_seconds)} · average completion {minutes(report.average_completion_seconds)}</p>
          <p>Overdue {report.overdue_count} ({Math.round(report.overdue_rate * 100)}%)</p>
          <p>Food order value {formatMinor(report.food_order_value_minor, report.currency)}</p>
          <p>Payments received {formatMinor(report.food_payments_received_minor, report.currency)}</p>
          <p>Refunds {formatMinor(report.food_refunds_minor, report.currency)}</p>
          <p>Unpaid, not revenue {formatMinor(report.food_unpaid_minor, report.currency)}</p>
          <p>Service fees recorded {formatMinor(report.service_fee_value_minor, report.currency)} · received {formatMinor(report.service_fees_received_minor, report.currency)}</p>
          <p>Satisfaction {report.guest_satisfaction.average_rating ?? '—'} from {report.guest_satisfaction.responses} responses</p>
          <h3>Most requested services</h3>
          {report.most_requested_services.map((row) => <p key={row.name}>{row.name} · {row.times}</p>)}
        </Modal>
      ) : null}
    </div>
  )
}

export function AuditPage() {
  const [rows, setRows] = useState<{ id: number; action: string; by: string | null; created_at: string }[]>([])
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    api<{ data: { id: number; action: string; by: string | null; created_at: string }[] }>('/admin/audit-logs', { token: staffToken() })
      .then((body) => setRows(body.data))
      .catch(setError)
  }, [])

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2>Audit</h2>
          <p className="muted">Recent hotel changes</p>
        </div>
      </div>
      <Notice error={error} />
      <div className="table-wrap card">
        <table>
          <thead><tr><th>Action</th><th>By</th><th>When</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td>{row.action}</td>
                <td>{row.by ?? 'System'}</td>
                <td>{row.created_at}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
