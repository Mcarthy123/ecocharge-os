export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'

const fmtGhs = (pesewas: number) =>
  `GH₵${(pesewas / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`
const fmtWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Accra',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
const fmtDay = (d: Date) =>
  d.toLocaleDateString('en-GB', { timeZone: 'Africa/Accra', weekday: 'short' })

const DAY = 86400000

// One tile per charger ("bay"): free, charging, offline or in maintenance.
function bayStyle(status: string) {
  if (status === 'available')
    return { box: 'border-accent/30 bg-accent/10', text: 'text-accent', label: 'Free' }
  if (status === 'in_use' || status === 'charging')
    return { box: 'border-yellow-500/30 bg-yellow-500/10', text: 'text-yellow-400', label: 'Charging' }
  if (status === 'maintenance')
    return { box: 'border-neutral-700 bg-base-800', text: 'text-neutral-400', label: 'Maintenance' }
  return { box: 'border-neutral-800 bg-base-950', text: 'text-neutral-500', label: 'Offline' }
}

// MVP simplification: an owner could belong to multiple organizations,
// but the UI here only surfaces the first one. A proper org-switcher is
// a follow-up once someone actually manages more than one business.
export default async function OwnerOverviewPage() {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: membership } = await supabase
    .from('organization_members')
    .select(
      'organization_id, organizations(id, name, status, subscription_status, trial_ends_at, current_period_end)'
    )
    .eq('user_id', user!.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  if (!membership) {
    return (
      <div className="max-w-md space-y-4">
        <h1 className="text-lg font-semibold">Set up your business</h1>
        <p className="text-sm text-neutral-400">
          Create your organization to start adding stations, chargers, and staff.
        </p>
        <Link
          href="/onboarding"
          className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
        >
          Create your organization
        </Link>
      </div>
    )
  }

  const org = (membership as any).organizations

  // Stations and their chargers
  const { data: stationsData } = await supabase
    .from('stations')
    .select('*')
    .eq('organization_id', org.id)
  const stations: any[] = stationsData ?? []
  const stationIds = stations.map((s) => s.id)

  let chargers: any[] = []
  if (stationIds.length) {
    const { data } = await supabase.from('chargers').select('*').in('station_id', stationIds)
    chargers = data ?? []
  }
  const chargersByStation = new Map<string, any[]>()
  for (const c of chargers) {
    const list = chargersByStation.get(c.station_id) ?? []
    list.push(c)
    chargersByStation.set(c.station_id, list)
  }

  // Bookings (last 30 days and upcoming), including ones made in the EcoCharge app
  const now = new Date()
  const startOfToday = new Date(now)
  startOfToday.setUTCHours(0, 0, 0, 0) // Ghana is on GMT, so UTC days match local days
  const thirtyDaysAgo = new Date(now.getTime() - 30 * DAY)

  let bookings: any[] = []
  if (stationIds.length) {
    const { data } = await supabase
      .from('bookings')
      .select(
        'id, reserved_from, reserved_until, status, amount_pesewas, source, driver_name, profiles(full_name), chargers!inner(ocpp_charge_point_id, stations!inner(name, organization_id))'
      )
      .eq('chargers.stations.organization_id', org.id)
      .gte('reserved_from', thirtyDaysAgo.toISOString())
      .order('reserved_from', { ascending: true })
      .limit(500)
    bookings = data ?? []
  }

  // Earnings for the last 7 days, today last
  const days = Array.from({ length: 7 }, (_, i) => new Date(startOfToday.getTime() - (6 - i) * DAY))
  const revenueByDay = days.map((d) =>
    bookings
      .filter((b) => {
        if (b.status !== 'completed') return false
        const t = new Date(b.reserved_from).getTime()
        return t >= d.getTime() && t < d.getTime() + DAY
      })
      .reduce((sum, b) => sum + (b.amount_pesewas || 0), 0)
  )
  const revenueToday = revenueByDay[6]
  const revenueYesterday = revenueByDay[5]
  const revenue7 = revenueByDay.reduce((a, b) => a + b, 0)
  const maxDay = Math.max(...revenueByDay, 1)
  const changePct =
    revenueYesterday > 0 ? Math.round(((revenueToday - revenueYesterday) / revenueYesterday) * 100) : null

  const bookingsToday = bookings.filter((b) => {
    const t = new Date(b.reserved_from).getTime()
    return t >= startOfToday.getTime() && t < startOfToday.getTime() + DAY
  }).length

  const upcoming = bookings
    .filter(
      (b) =>
        new Date(b.reserved_until) >= now &&
        ['pending', 'confirmed', 'in_queue'].includes(b.status)
    )
    .slice(0, 5)

  // Subscription state (same rules as the Subscription page)
  const trialEnds = org.trial_ends_at ? new Date(org.trial_ends_at) : null
  const periodEnd = org.current_period_end ? new Date(org.current_period_end) : null
  let subState: 'complimentary' | 'active' | 'trial' | 'expired'
  if (org.subscription_status === 'complimentary') subState = 'complimentary'
  else if (periodEnd && periodEnd > now) subState = 'active'
  else if (trialEnds && trialEnds > now) subState = 'trial'
  else subState = 'expired'
  const trialDaysLeft = trialEnds ? Math.max(0, Math.ceil((trialEnds.getTime() - now.getTime()) / DAY)) : 0

  const hour = now.getUTCHours() // Ghana is on GMT
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-neutral-400">{greeting}</p>
          <h1 className="text-xl font-semibold">{org.name}</h1>
        </div>
        <span
          className={
            'rounded-full px-3 py-1 text-xs ' +
            (org.status === 'approved'
              ? 'bg-accent/15 text-accent'
              : org.status === 'pending'
              ? 'bg-yellow-500/15 text-yellow-400'
              : 'bg-red-500/15 text-red-400')
          }
        >
          {org.status === 'approved' ? 'Approved' : org.status === 'pending' ? 'Waiting for approval' : org.status}
        </span>
      </div>

      {org.status === 'pending' && (
        <p className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-yellow-300">
          EcoCharge is reviewing your business. You can add stations now. They go live in the driver app once approved.
        </p>
      )}

      {subState === 'trial' && (
        <Link
          href="/owner/subscription"
          className="flex items-center justify-between rounded-lg border border-neutral-800 bg-base-900 p-3 text-sm hover:bg-base-800"
        >
          <span>
            Free trial: <span className="font-medium">{trialDaysLeft} {trialDaysLeft === 1 ? 'day' : 'days'} left</span>
          </span>
          <span className="text-accent">Choose a plan →</span>
        </Link>
      )}
      {subState === 'expired' && (
        <Link
          href="/owner/subscription"
          className="flex items-center justify-between rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 hover:bg-red-500/20"
        >
          <span>Your subscription has ended.</span>
          <span>Renew now →</span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-neutral-800 bg-base-900 p-4">
          <p className="text-sm text-neutral-400">Earned today</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{fmtGhs(revenueToday)}</p>
          {changePct !== null && (
            <p className={'mt-1 text-xs ' + (changePct >= 0 ? 'text-accent' : 'text-red-400')}>
              {changePct >= 0 ? '↑' : '↓'} {Math.abs(changePct)}% on yesterday
            </p>
          )}
        </div>
        <div className="rounded-xl border border-neutral-800 bg-base-900 p-4">
          <p className="text-sm text-neutral-400">Bookings today</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{bookingsToday}</p>
          <p className="mt-1 text-xs text-neutral-500">{upcoming.length} coming up</p>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-medium text-neutral-300">Your stations</h2>
          <Link href="/owner/stations" className="text-sm text-accent hover:underline">
            Manage
          </Link>
        </div>

        {stations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-neutral-700 p-6 text-center">
            <p className="text-sm font-medium">Add your first station</p>
            <p className="mt-1 text-sm text-neutral-400">
              Drivers will find it in the EcoCharge app once it&apos;s approved.
            </p>
            <Link
              href="/owner/stations/new"
              className="mt-4 inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
            >
              Add station
            </Link>
          </div>
        ) : (
          stations.map((s) => {
            const bays = chargersByStation.get(s.id) ?? []
            const live = s.status === 'active'
            return (
              <div key={s.id} className="rounded-xl border border-neutral-800 bg-base-900 p-4">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <p className="font-medium">{s.name}</p>
                    <p className="text-xs text-neutral-500">{s.city ?? s.address ?? ''}</p>
                  </div>
                  <span className={'text-xs ' + (live ? 'text-accent' : 'text-yellow-400')}>
                    {live ? 'Live in the app' : 'Waiting for approval'}
                  </span>
                </div>
                {bays.length === 0 ? (
                  <p className="text-sm text-neutral-500">No chargers yet.</p>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    {bays.map((c, i) => {
                      const st = bayStyle(String(c.status))
                      const kw = c.power_kw ?? c.max_power_kw ?? c.rated_power_kw
                      return (
                        <div key={c.id} className={'rounded-lg border p-3 ' + st.box}>
                          <p className="truncate text-sm font-medium text-neutral-200">
                            {c.ocpp_charge_point_id ?? `Charger ${i + 1}`}
                          </p>
                          <p className={'mt-1 text-xs ' + st.text}>
                            {st.label}
                            {typeof kw === 'number' ? ` · ${kw} kW` : ''}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      <div className="rounded-xl border border-neutral-800 bg-base-900 p-4">
        <div className="mb-4 flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-neutral-300">Last 7 days</h2>
          <p className="text-sm text-neutral-400">{fmtGhs(revenue7)}</p>
        </div>
        <div className="flex h-20 items-end gap-2">
          {revenueByDay.map((v, i) => (
            <div
              key={i}
              className={'flex-1 rounded-sm ' + (i === 6 ? 'bg-accent' : 'bg-accent/40')}
              style={{ height: `${v > 0 ? Math.max(8, Math.round((v / maxDay) * 100)) : 4}%` }}
              title={fmtGhs(v)}
            />
          ))}
        </div>
        <div className="mt-2 flex gap-2 text-[11px] text-neutral-500">
          {days.map((d, i) => (
            <span key={i} className="flex-1 text-center">
              {fmtDay(d)}
            </span>
          ))}
        </div>
        {revenue7 === 0 && (
          <p className="mt-3 text-sm text-neutral-500">
            Earnings from completed charging sessions will show up here.
          </p>
        )}
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-neutral-300">Coming up</h2>
        {upcoming.length === 0 ? (
          <p className="text-sm text-neutral-500">No upcoming reservations.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-base-900">
            {upcoming.map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-3 p-3">
                <div>
                  <p className="text-sm">
                    {b.driver_name ?? b.profiles?.full_name ?? 'Driver'} · {b.chargers?.stations?.name ?? 'Station'}
                  </p>
                  <p className="text-xs text-neutral-500">
                    {fmtWhen(b.reserved_from)} · {b.chargers?.ocpp_charge_point_id}
                  </p>
                </div>
                {b.source === 'ghana' && (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs text-accent">From the app</span>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
