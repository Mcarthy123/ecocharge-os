export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { getUserContext } from '@/lib/auth/getUserContext'

const fmtGhs = (pesewas: number) =>
  `GH₵${(pesewas / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

function Stat({ label, value, note }: { label: string; value: string | number; note?: string }) {
  return (
    <div className="rounded-lg border border-neutral-800 bg-base-900 p-4">
      <p className="text-xs uppercase tracking-wide text-neutral-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      {note && <p className="mt-1 text-xs text-neutral-500">{note}</p>}
    </div>
  )
}

// Platform overview for the EcoCharge team. It reads across ALL businesses,
// so it uses the server-side database key, and only after confirming that
// the logged-in person is a platform admin.
export default async function AdminOverviewPage() {
  const ctx = await getUserContext()
  if (!ctx || ctx.platformRole !== 'platform_admin') redirect('/unauthorized')

  const db = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

  const now = new Date()
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 86400000).toISOString()

  const [orgsRes, stationsRes, chargersRes, paymentsRes, bookingsRes] = await Promise.all([
    db
      .from('organizations')
      .select('id, name, status, plan, subscription_status, trial_ends_at, current_period_end, created_at')
      .order('created_at', { ascending: false })
      .limit(1000),
    db.from('stations').select('id', { count: 'exact', head: true }),
    db.from('chargers').select('status').limit(5000),
    db.from('subscription_payments').select('amount_pesewas, paid_at').eq('status', 'paid').limit(1000),
    db
      .from('bookings')
      .select('amount_pesewas')
      .eq('status', 'completed')
      .gte('reserved_from', thirtyDaysAgo)
      .limit(5000),
  ])

  for (const r of [orgsRes, stationsRes, chargersRes, paymentsRes, bookingsRes]) {
    if (r.error) console.error('admin overview query failed:', r.error.message)
  }

  const orgs: any[] = orgsRes.data ?? []
  const chargers: any[] = chargersRes.data ?? []
  const payments: any[] = paymentsRes.data ?? []
  const bookings: any[] = bookingsRes.data ?? []

  const countOrgs = (status: string) => orgs.filter((o) => o.status === status).length
  const pending = countOrgs('pending')

  // Subscription state per business, worked out the same way as the owner's page
  const subState = (o: any) => {
    if (o.subscription_status === 'complimentary') return 'complimentary'
    if (o.current_period_end && new Date(o.current_period_end) > now) return 'active'
    if (o.trial_ends_at && new Date(o.trial_ends_at) > now) return 'trial'
    return 'expired'
  }
  const subCounts = { active: 0, trial: 0, expired: 0, complimentary: 0 } as Record<string, number>
  for (const o of orgs) subCounts[subState(o)]++

  const chargerCount = (...names: string[]) => chargers.filter((c) => names.includes(c.status)).length

  const subscriptionRevenue = payments.reduce((s, p) => s + (p.amount_pesewas || 0), 0)
  const subscriptionRevenue30 = payments
    .filter((p) => p.paid_at && p.paid_at >= thirtyDaysAgo)
    .reduce((s, p) => s + (p.amount_pesewas || 0), 0)
  const bookingRevenue30 = bookings.reduce((s, b) => s + (b.amount_pesewas || 0), 0)

  const recent = orgs.slice(0, 5)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Platform overview</h1>
        <p className="text-sm text-neutral-400">Everything across all businesses on EcoCharge OS.</p>
      </div>

      {pending > 0 && (
        <Link
          href="/admin/organizations"
          className="block rounded-lg border border-accent/40 bg-accent/10 p-4 text-sm text-accent hover:bg-accent/20"
        >
          {pending} {pending === 1 ? 'business is' : 'businesses are'} waiting for your approval →
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Stat
          label="Businesses"
          value={orgs.length}
          note={`${countOrgs('approved')} approved · ${pending} pending · ${countOrgs('suspended')} suspended`}
        />
        <Stat label="Stations" value={stationsRes.count ?? 0} />
        <Stat
          label="Chargers"
          value={chargers.length}
          note={`${chargerCount('available')} available · ${chargerCount('in_use', 'charging')} in use · ${chargerCount('offline')} offline · ${chargerCount('maintenance')} maintenance`}
        />
        <Stat
          label="Subscriptions"
          value={subCounts.active}
          note={`${subCounts.active} paid · ${subCounts.trial} on trial · ${subCounts.expired} ended · ${subCounts.complimentary} complimentary`}
        />
        <Stat label="Subscription income, 30 days" value={fmtGhs(subscriptionRevenue30)} note={`All time: ${fmtGhs(subscriptionRevenue)}`} />
        <Stat label="Charging revenue, 30 days" value={fmtGhs(bookingRevenue30)} note="Completed bookings, all stations" />
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-neutral-400">Newest businesses</h2>
        {recent.length === 0 ? (
          <p className="text-sm text-neutral-500">No businesses yet.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
            {recent.map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-3 p-3">
                <div>
                  <p className="text-sm">{o.name}</p>
                  <p className="text-xs text-neutral-500">
                    Joined {fmtDate(o.created_at)} · {o.plan}
                  </p>
                </div>
                <span
                  className={
                    'rounded-full px-2 py-0.5 text-xs ' +
                    (o.status === 'approved'
                      ? 'bg-accent/20 text-accent'
                      : o.status === 'pending'
                      ? 'bg-yellow-500/20 text-yellow-400'
                      : 'bg-red-500/20 text-red-400')
                  }
                >
                  {o.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <Link
          href="/admin/organizations"
          className="inline-block rounded-md border border-neutral-700 px-4 py-2 text-sm hover:bg-base-800"
        >
          Organizations →
        </Link>
        <Link
          href="/admin/subscriptions"
          className="inline-block rounded-md border border-neutral-700 px-4 py-2 text-sm hover:bg-base-800"
        >
          Subscriptions →
        </Link>
      </div>
    </div>
  )
}
