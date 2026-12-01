export const dynamic = 'force-dynamic'
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import AutoRefresh from './AutoRefresh'

const TZ = 'Africa/Accra'

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })

const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: TZ,
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })

const STATUS_STYLES: Record<string, string> = {
  available: 'bg-accent/20 text-accent',
  in_use: 'bg-blue-500/20 text-blue-400',
  offline: 'bg-neutral-800 text-neutral-400',
  maintenance: 'bg-yellow-500/20 text-yellow-400',
}

// Works out when one charger will be free, from the bookings that are using it right now.
function waitFor(charger: any, bookings: any[], now: number) {
  const mine = bookings.filter((b) => b.charger_id === charger.id)
  const endMs = (b: any) => (b.reserved_until ? new Date(b.reserved_until).getTime() : 0)
  const startMs = (b: any) => new Date(b.reserved_from).getTime()

  // In use now: the end time is still ahead, and it is charging or its start time has passed.
  const busy = mine.filter(
    (b) => endMs(b) > now && (b.status === 'charging' || startMs(b) <= now)
  )
  // Still charging after the end time has passed.
  const overdue = mine.filter((b) => b.status === 'charging' && endMs(b) > 0 && endMs(b) <= now)
  const upcoming = mine.find((b) => startMs(b) > now)

  let label = 'Free now'
  let tone = 'text-accent'
  if (busy.length) {
    const freeAt = Math.max(...busy.map(endMs))
    const mins = Math.max(1, Math.ceil((freeAt - now) / 60000))
    label = `Free in ${mins} min`
    tone = 'text-yellow-400'
  } else if (overdue.length) {
    const lateBy = Math.max(1, Math.ceil((now - Math.max(...overdue.map(endMs))) / 60000))
    label = `Overdue by ${lateBy} min`
    tone = 'text-red-400'
  }

  return {
    label,
    tone,
    next: upcoming ? `Next booking at ${fmtTime(upcoming.reserved_from)}` : null,
  }
}

export default async function ManagerQueuePage() {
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

  const { data: bookingRows } = await supabase
    .from('bookings')
    .select(
      'id, charger_id, reserved_from, reserved_until, status, driver_id, driver_name, driver_vehicle, profiles(full_name), chargers!inner(ocpp_charge_point_id, stations!inner(name, organization_id))'
    )
    .eq('chargers.stations.organization_id', membership.organization_id)
    .in('status', ['confirmed', 'charging'])
    .order('reserved_from', { ascending: true })
  const bookings: any[] = bookingRows ?? []

  const { data: chargerRows } = await supabase
    .from('chargers')
    .select('id, ocpp_charge_point_id, status, stations!inner(name, organization_id)')
    .eq('stations.organization_id', membership.organization_id)
  const chargers: any[] = (chargerRows ?? []).sort(
    (a: any, b: any) =>
      String(a.stations?.name).localeCompare(String(b.stations?.name)) ||
      String(a.ocpp_charge_point_id).localeCompare(String(b.ocpp_charge_point_id))
  )

  const now = Date.now()

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />

      <div>
        <h1 className="text-lg font-semibold">Queue</h1>
        <p className="text-sm text-neutral-400">
          Live bookings and how long each charger will be busy. Updates every 30 seconds.
        </p>
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Chargers right now</h2>
        {chargers.length === 0 ? (
          <p className="text-sm text-neutral-400">No chargers yet.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
            {chargers.map((c) => {
              const w = waitFor(c, bookings, now)
              return (
                <div key={c.id} className="flex items-center justify-between gap-3 p-4">
                  <div>
                    <p className="text-sm font-medium">
                      {c.stations?.name} · {c.ocpp_charge_point_id}
                    </p>
                    {w.next && <p className="text-xs text-neutral-500">{w.next}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className={'text-sm font-semibold ' + w.tone}>{w.label}</p>
                    <span
                      className={
                        'mt-1 inline-block rounded-full px-2 py-0.5 text-xs ' +
                        (STATUS_STYLES[c.status] ?? 'bg-neutral-800 text-neutral-400')
                      }
                    >
                      {String(c.status ?? 'offline').replace('_', ' ')}
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Bookings</h2>
        {bookings.length === 0 ? (
          <p className="text-sm text-neutral-400">Nothing in the queue right now.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
            {bookings.map((b: any) => (
              <div key={b.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm font-medium">
                    {b.profiles?.full_name ?? b.driver_name ?? 'Unknown driver'} ·{' '}
                    {b.chargers?.stations?.name ?? 'Unknown station'}
                  </p>
                  <p className="text-xs text-neutral-500">
                    Charger {b.chargers?.ocpp_charge_point_id} · {fmtWhen(b.reserved_from)}
                    {b.reserved_until ? ` to ${fmtTime(b.reserved_until)}` : ''}
                    {b.driver_vehicle ? ` · ${b.driver_vehicle}` : ''}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-medium capitalize text-accent">
                  {b.status.replace('_', ' ')}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
