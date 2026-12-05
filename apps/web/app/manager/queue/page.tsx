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
  available: 'bg-accent/15 text-accent',
  in_use: 'bg-yellow-500/15 text-yellow-400',
  offline: 'bg-neutral-800 text-neutral-400',
  maintenance: 'bg-neutral-800 text-neutral-300',
}

type Kind = 'free' | 'busy' | 'overdue' | 'offline'

const KIND_STYLES: Record<Kind, { box: string; text: string }> = {
  free: { box: 'border-accent/30', text: 'text-accent' },
  busy: { box: 'border-yellow-500/30', text: 'text-yellow-400' },
  overdue: { box: 'border-red-500/40', text: 'text-red-400' },
  offline: { box: 'border-neutral-800', text: 'text-neutral-500' },
}

const driverOf = (b: any) => b.profiles?.full_name ?? b.driver_name ?? 'Unknown driver'

// Works out when one charger will be free, from the bookings that are using it right now.
function laneFor(charger: any, bookings: any[], now: number) {
  const mine = bookings.filter((b) => b.charger_id === charger.id)
  const endMs = (b: any) => (b.reserved_until ? new Date(b.reserved_until).getTime() : 0)
  const startMs = (b: any) => new Date(b.reserved_from).getTime()

  // In use now: the end time is still ahead, and it is charging or its start time has passed.
  const busy = mine.filter((b) => endMs(b) > now && (b.status === 'charging' || startMs(b) <= now))
  // Still charging after the end time has passed.
  const overdue = mine.filter((b) => b.status === 'charging' && endMs(b) > 0 && endMs(b) <= now)
  const upcoming = mine.filter((b) => startMs(b) > now).sort((a, b) => startMs(a) - startMs(b))

  let kind: Kind = 'free'
  let label = 'Free now'
  let current: any = null

  if (busy.length) {
    current = busy[0]
    const freeAt = Math.max(...busy.map(endMs))
    const mins = Math.max(1, Math.ceil((freeAt - now) / 60000))
    kind = 'busy'
    label = `Free in ${mins} min`
  } else if (overdue.length) {
    current = overdue[0]
    const lateBy = Math.max(1, Math.ceil((now - Math.max(...overdue.map(endMs))) / 60000))
    kind = 'overdue'
    label = `Overdue by ${lateBy} min`
  } else if (charger.status === 'offline') {
    kind = 'offline'
    label = 'Offline'
  } else if (charger.status === 'maintenance') {
    kind = 'offline'
    label = 'In maintenance'
  }

  let progress = 0
  if (current && endMs(current) > startMs(current)) {
    progress = Math.min(1, Math.max(0, (now - startMs(current)) / (endMs(current) - startMs(current))))
  }
  if (kind === 'overdue') progress = 1

  return { kind, label, current, upcoming, progress }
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
  const lanes = chargers.map((c) => ({ charger: c, lane: laneFor(c, bookings, now) }))

  // Group the lanes by station
  const stationNames: string[] = []
  const byStation = new Map<string, typeof lanes>()
  for (const l of lanes) {
    const name = String(l.charger.stations?.name ?? 'Station')
    if (!byStation.has(name)) {
      byStation.set(name, [])
      stationNames.push(name)
    }
    byStation.get(name)!.push(l)
  }

  const countKind = (k: Kind) => lanes.filter((l) => l.lane.kind === k).length
  const waiting = lanes.reduce((n, l) => n + l.lane.upcoming.length, 0)

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />

      <div>
        <h1 className="text-lg font-semibold">Queue</h1>
        <p className="text-sm text-neutral-400">
          Who is charging, who is next, and when each charger is free. Updates every 30 seconds.
        </p>
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-accent/15 px-3 py-1 text-accent">{countKind('free')} free</span>
          <span className="rounded-full bg-yellow-500/15 px-3 py-1 text-yellow-400">
            {countKind('busy') + countKind('overdue')} charging
          </span>
          <span className="rounded-full bg-base-800 px-3 py-1 text-neutral-300">{waiting} waiting</span>
          {countKind('offline') > 0 && (
            <span className="rounded-full bg-base-800 px-3 py-1 text-neutral-400">
              {countKind('offline')} offline
            </span>
          )}
        </div>
      </div>

      {chargers.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-700 p-6 text-center">
          <p className="text-sm font-medium">No chargers yet</p>
          <p className="mt-1 text-sm text-neutral-400">Add a charger to a station and it will appear here.</p>
        </div>
      ) : (
        stationNames.map((name) => (
          <section key={name} className="space-y-3">
            <h2 className="text-sm font-medium text-neutral-300">{name}</h2>
            {byStation.get(name)!.map(({ charger: c, lane }) => {
              const st = KIND_STYLES[lane.kind]
              return (
                <div key={c.id} className={'rounded-xl border bg-base-900 p-4 ' + st.box}>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{c.ocpp_charge_point_id}</p>
                      <span
                        className={
                          'mt-1 inline-block rounded-full px-2 py-0.5 text-xs ' +
                          (STATUS_STYLES[c.status] ?? 'bg-neutral-800 text-neutral-400')
                        }
                      >
                        {String(c.status ?? 'offline').replace('_', ' ')}
                      </span>
                    </div>
                    <p className={'text-right text-base font-semibold ' + st.text}>{lane.label}</p>
                  </div>

                  {lane.current && (
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-sm">
                        <span>
                          <span className="text-neutral-500">Charging now: </span>
                          {driverOf(lane.current)}
                        </span>
                        <span className="text-xs text-neutral-500">
                          until {lane.current.reserved_until ? fmtTime(lane.current.reserved_until) : '—'}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 rounded-full bg-base-800">
                        <div
                          className={'h-1.5 rounded-full ' + (lane.kind === 'overdue' ? 'bg-red-400' : 'bg-yellow-400')}
                          style={{ width: `${Math.round(lane.progress * 100)}%` }}
                        />
                      </div>
                      {lane.current.driver_vehicle && (
                        <p className="mt-1 text-xs text-neutral-500">{lane.current.driver_vehicle}</p>
                      )}
                    </div>
                  )}

                  {lane.upcoming.length > 0 && (
                    <div className="mt-4 border-t border-neutral-800 pt-3">
                      <p className="mb-2 text-xs uppercase tracking-wide text-neutral-500">Next up</p>
                      <div className="space-y-2">
                        {lane.upcoming.slice(0, 3).map((b: any, i: number) => (
                          <div key={b.id} className="flex items-center justify-between gap-3 text-sm">
                            <span className="flex items-center gap-2">
                              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-base-800 text-xs text-neutral-400">
                                {i + 1}
                              </span>
                              {driverOf(b)}
                            </span>
                            <span className="text-xs text-neutral-500">
                              {fmtWhen(b.reserved_from)}
                              {b.reserved_until ? ` – ${fmtTime(b.reserved_until)}` : ''}
                            </span>
                          </div>
                        ))}
                        {lane.upcoming.length > 3 && (
                          <p className="text-xs text-neutral-500">+ {lane.upcoming.length - 3} more</p>
                        )}
                      </div>
                    </div>
                  )}

                  {!lane.current && lane.upcoming.length === 0 && lane.kind === 'free' && (
                    <p className="mt-3 text-sm text-neutral-500">Nobody is booked on this charger right now.</p>
                  )}
                </div>
              )
            })}
          </section>
        ))
      )}
    </div>
  )
}
