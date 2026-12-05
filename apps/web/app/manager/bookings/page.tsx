export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { updateBookingStatus, setBookingAmount, generatePaymentLink } from '@/lib/actions/bookings'

const DAY = 86400000

const STATUS_STYLES: Record<string, string> = {
  pending: 'bg-yellow-500/15 text-yellow-400',
  confirmed: 'bg-accent/15 text-accent',
  in_queue: 'bg-blue-500/15 text-blue-400',
  cancelled: 'bg-neutral-800 text-neutral-400',
  completed: 'bg-neutral-800 text-neutral-300',
  no_show: 'bg-red-500/15 text-red-400',
}

const PAYMENT_STYLES: Record<string, string> = {
  paid: 'text-accent',
  unpaid: 'text-neutral-400',
  failed: 'text-red-400',
}

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', {
    timeZone: 'Africa/Accra',
    hour: '2-digit',
    minute: '2-digit',
  })
const fmtGhs = (pesewas: number) => `GH₵${(pesewas / 100).toFixed(2)}`

function ActionButton({
  bookingId,
  newStatus,
  label,
  primary,
}: {
  bookingId: string
  newStatus: string
  label: string
  primary?: boolean
}) {
  return (
    <form action={updateBookingStatus}>
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="newStatus" value={newStatus} />
      <button
        type="submit"
        className={
          primary
            ? 'rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted'
            : 'rounded-md border border-neutral-700 px-4 py-2 text-sm hover:bg-base-800'
        }
      >
        {label}
      </button>
    </form>
  )
}

function BookingCard({ booking }: { booking: any }) {
  const b = booking
  const station = b.chargers?.stations
  const charger = b.chargers
  const fromApp = b.source === 'ghana'
  const driverName = b.driver_name ?? b.profiles?.full_name ?? 'Unknown driver'
  const paymentStatus = b.payment_status ?? 'unpaid'
  const open = b.status === 'pending' || b.status === 'in_queue'

  return (
    <div className="rounded-xl border border-neutral-800 bg-base-900 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-base font-semibold tabular-nums">
            {fmtTime(b.reserved_from)} – {fmtTime(b.reserved_until)}
          </p>
          <p className="text-xs text-neutral-500">{fmtDate(b.reserved_from)}</p>
        </div>
        <span
          className={
            'rounded-full px-3 py-1 text-xs ' + (STATUS_STYLES[b.status] ?? 'bg-neutral-800 text-neutral-400')
          }
        >
          {String(b.status).replace('_', ' ')}
        </span>
      </div>

      <div className="mt-3">
        <p className="text-sm font-medium">{driverName}</p>
        <p className="text-xs text-neutral-400">
          {station?.name ?? 'Unknown station'} · {charger?.ocpp_charge_point_id ?? 'Charger'}
          {b.driver_vehicle ? ` · ${b.driver_vehicle}` : ''}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-sm tabular-nums">
            {b.amount_pesewas != null ? fmtGhs(b.amount_pesewas) : 'No amount set'}
          </span>
          {fromApp && (
            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">
              From the app{b.external_reference ? ` · ${b.external_reference}` : ''}
            </span>
          )}
        </div>
      </div>

      {/* Main actions */}
      {!fromApp && (open || b.status === 'confirmed') && (
        <div className="mt-4 flex flex-wrap gap-2">
          {open && (
            <>
              <ActionButton bookingId={b.id} newStatus="confirmed" label="Confirm" primary />
              <ActionButton bookingId={b.id} newStatus="cancelled" label="Cancel" />
            </>
          )}
          {b.status === 'confirmed' && (
            <>
              <ActionButton bookingId={b.id} newStatus="completed" label="Mark complete" primary />
              <ActionButton bookingId={b.id} newStatus="no_show" label="No-show" />
            </>
          )}
        </div>
      )}

      {/* Payment, kept tucked away until needed */}
      {fromApp ? (
        <p className="mt-3 text-xs text-neutral-500">Payment is handled in the EcoCharge app.</p>
      ) : (
        <details className="mt-4 rounded-lg border border-neutral-800 bg-base-950">
          <summary className="flex cursor-pointer items-center justify-between px-3 py-2 text-sm text-neutral-300">
            <span>Payment</span>
            <span className={'text-xs ' + (PAYMENT_STYLES[paymentStatus] ?? 'text-neutral-400')}>
              {paymentStatus}
            </span>
          </summary>
          <div className="space-y-3 border-t border-neutral-800 p-3">
            <form action={setBookingAmount} className="flex items-center gap-2">
              <input type="hidden" name="bookingId" value={b.id} />
              <input
                type="number"
                name="amountGhs"
                step="0.01"
                min="0"
                placeholder="Amount in GH₵"
                defaultValue={b.amount_pesewas != null ? (b.amount_pesewas / 100).toFixed(2) : ''}
                className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
              />
              <button
                type="submit"
                className="rounded-md border border-neutral-700 px-3 py-2 text-sm hover:bg-base-800"
              >
                Set
              </button>
            </form>

            {b.amount_pesewas != null && paymentStatus !== 'paid' && (
              <form action={generatePaymentLink} className="space-y-2">
                <input type="hidden" name="bookingId" value={b.id} />
                <input type="hidden" name="amountPesewas" value={b.amount_pesewas} />
                <div className="flex items-center gap-2">
                  <input
                    type="email"
                    name="driverEmail"
                    placeholder="driver@email.com"
                    required
                    className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm"
                  />
                  <button
                    type="submit"
                    className="whitespace-nowrap rounded-md border border-neutral-700 px-3 py-2 text-sm hover:bg-base-800"
                  >
                    {b.payment_link ? 'New link' : 'Get link'}
                  </button>
                </div>
              </form>
            )}

            {b.payment_link && (
              <a
                href={b.payment_link}
                target="_blank"
                rel="noreferrer"
                className="block break-all text-xs text-accent underline"
              >
                {b.payment_link}
              </a>
            )}
          </div>
        </details>
      )}
    </div>
  )
}

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null
  return (
    <section className="space-y-3">
      <h2 className="flex items-center gap-2 text-sm font-medium text-neutral-300">
        {title}
        <span className="rounded-full bg-base-800 px-2 py-0.5 text-xs text-neutral-400">{count}</span>
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  )
}

export default async function ManagerBookingsPage() {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user!.id)
    .in('role', ['manager', 'owner'])
    .limit(1)
    .maybeSingle()

  if (!membership) redirect('/unauthorized')

  const { data: bookings } = await supabase
    .from('bookings')
    .select(
      'id, reserved_from, reserved_until, status, amount_pesewas, payment_status, payment_link, payment_reference, driver_id, source, driver_name, driver_vehicle, external_reference, profiles(full_name), chargers!inner(id, ocpp_charge_point_id, stations!inner(id, name, organization_id))'
    )
    .eq('chargers.stations.organization_id', membership.organization_id)
    .order('reserved_from', { ascending: false })

  const all = ((bookings ?? []) as any[]).slice()
  const now = new Date()
  const startToday = new Date(now)
  startToday.setUTCHours(0, 0, 0, 0) // Ghana is on GMT, so UTC days match local days
  const endToday = new Date(startToday.getTime() + DAY)
  const startMs = (b: any) => new Date(b.reserved_from).getTime()

  const needsAction = all
    .filter((b) => ['pending', 'in_queue'].includes(b.status) && new Date(b.reserved_until) >= now)
    .sort((a, b) => startMs(a) - startMs(b))
  const used = new Set(needsAction.map((b) => b.id))

  const today = all
    .filter((b) => !used.has(b.id) && startMs(b) >= startToday.getTime() && startMs(b) < endToday.getTime())
    .sort((a, b) => startMs(a) - startMs(b))
  const upcoming = all
    .filter((b) => !used.has(b.id) && startMs(b) >= endToday.getTime())
    .sort((a, b) => startMs(a) - startMs(b))
  const past = all
    .filter((b) => !used.has(b.id) && startMs(b) < startToday.getTime())
    .sort((a, b) => startMs(b) - startMs(a))
  const pastShown = past.slice(0, 20)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Bookings</h1>
        <p className="text-sm text-neutral-400">
          Bookings made in the EcoCharge app appear here automatically.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-yellow-400">
            {needsAction.length} need action
          </span>
          <span className="rounded-full bg-base-800 px-3 py-1 text-neutral-300">{today.length} today</span>
          <span className="rounded-full bg-base-800 px-3 py-1 text-neutral-300">{upcoming.length} upcoming</span>
        </div>
      </div>

      {all.length === 0 && (
        <div className="rounded-xl border border-dashed border-neutral-700 p-6 text-center">
          <p className="text-sm font-medium">No bookings yet</p>
          <p className="mt-1 text-sm text-neutral-400">
            When a driver books one of your chargers, it will show up here.
          </p>
        </div>
      )}

      <Section title="Needs your action" count={needsAction.length}>
        {needsAction.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
      </Section>

      <Section title="Today" count={today.length}>
        {today.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
      </Section>

      <Section title="Upcoming" count={upcoming.length}>
        {upcoming.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
      </Section>

      <Section title="Earlier" count={pastShown.length}>
        {pastShown.map((b) => (
          <BookingCard key={b.id} booking={b} />
        ))}
        {past.length > pastShown.length && (
          <p className="text-center text-xs text-neutral-500">Showing the latest {pastShown.length} of {past.length}.</p>
        )}
      </Section>
    </div>
  )
}
