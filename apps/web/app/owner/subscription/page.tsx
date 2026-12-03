export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import { startSubscriptionPayment } from '@/lib/actions/subscription'

const fmtGhs = (pesewas: number) =>
  `GH₵${(pesewas / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`
const fmtDate = (d: Date) =>
  d.toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

export default async function OwnerSubscriptionPage({
  searchParams,
}: {
  searchParams: { paid?: string; error?: string }
}) {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: membership } = await supabase
    .from('organization_members')
    .select(
      'organization_id, organizations(id, name, plan, subscription_status, trial_ends_at, current_period_end)'
    )
    .eq('user_id', user!.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  if (!membership) {
    return (
      <div className="max-w-md space-y-4">
        <h1 className="text-lg font-semibold">Subscription</h1>
        <p className="text-sm text-neutral-400">Create your organization first.</p>
        <Link
          href="/owner/onboarding"
          className="inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
        >
          Create your organization
        </Link>
      </div>
    )
  }

  const org = (membership as any).organizations

  const { data: plansData } = await supabase
    .from('plans')
    .select('key, name, price_pesewas, max_stations, max_chargers, contact_only, sort_order')
    .order('sort_order', { ascending: true })
  const plans: any[] = plansData ?? []

  // How much the owner is using right now
  const { data: stations } = await supabase
    .from('stations')
    .select('id')
    .eq('organization_id', org.id)
  const stationIds = (stations ?? []).map((s: any) => s.id)
  let chargerCount = 0
  if (stationIds.length) {
    const { count } = await supabase
      .from('chargers')
      .select('id', { count: 'exact', head: true })
      .in('station_id', stationIds)
    chargerCount = count ?? 0
  }

  const now = new Date()
  const trialEnds = org.trial_ends_at ? new Date(org.trial_ends_at) : null
  const periodEnd = org.current_period_end ? new Date(org.current_period_end) : null

  let state: 'complimentary' | 'active' | 'trial' | 'expired'
  if (org.subscription_status === 'complimentary') state = 'complimentary'
  else if (periodEnd && periodEnd > now) state = 'active'
  else if (trialEnds && trialEnds > now) state = 'trial'
  else state = 'expired'

  const daysLeft = trialEnds
    ? Math.max(0, Math.ceil((trialEnds.getTime() - now.getTime()) / 86400000))
    : 0

  const currentPlan = plans.find((p) => p.key === org.plan)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Subscription</h1>
        <p className="text-sm text-neutral-400">{org.name}</p>
      </div>

      {searchParams.paid === '1' && (
        <p className="rounded-md border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Thank you. Your payment is being confirmed. If the status below has not changed,
          refresh this page in a few seconds.
        </p>
      )}
      {searchParams.error && (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {searchParams.error}
        </p>
      )}

      <div className="rounded-lg border border-neutral-800 bg-base-900 p-4">
        <p className="text-xs uppercase tracking-wide text-neutral-500">Status</p>
        {state === 'complimentary' && (
          <p className="mt-1 text-lg font-semibold text-accent">Complimentary access</p>
        )}
        {state === 'active' && (
          <>
            <p className="mt-1 text-lg font-semibold text-accent">
              Active · {currentPlan?.name ?? org.plan}
            </p>
            <p className="mt-1 text-sm text-neutral-400">
              Paid until {periodEnd ? fmtDate(periodEnd) : ''}
            </p>
          </>
        )}
        {state === 'trial' && (
          <>
            <p className="mt-1 text-lg font-semibold">Free trial</p>
            <p className="mt-1 text-sm text-neutral-400">
              {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left (ends{' '}
              {trialEnds ? fmtDate(trialEnds) : ''}). The trial uses Starter limits.
            </p>
          </>
        )}
        {state === 'expired' && (
          <>
            <p className="mt-1 text-lg font-semibold text-red-400">Subscription ended</p>
            <p className="mt-1 text-sm text-neutral-400">
              Choose a plan below to keep using EcoCharge OS.
            </p>
          </>
        )}

        {state !== 'complimentary' && currentPlan && (
          <p className="mt-3 text-sm text-neutral-400">
            Using {stationIds.length} of {currentPlan.max_stations ?? 'unlimited'} stations and{' '}
            {chargerCount} of {currentPlan.max_chargers ?? 'unlimited'} chargers.
          </p>
        )}
      </div>

      {state !== 'complimentary' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {plans.map((p) => {
            const isCurrent = state === 'active' && org.plan === p.key
            return (
              <div
                key={p.key}
                className={
                  'flex flex-col rounded-lg border bg-base-900 p-4 ' +
                  (isCurrent ? 'border-accent' : 'border-neutral-800')
                }
              >
                <p className="text-sm font-semibold">{p.name}</p>
                <p className="mt-2 text-2xl font-semibold">
                  {p.contact_only || !p.price_pesewas ? 'Custom' : fmtGhs(p.price_pesewas)}
                </p>
                {!p.contact_only && p.price_pesewas ? (
                  <p className="text-xs text-neutral-500">per year</p>
                ) : null}
                <ul className="mt-3 flex-1 space-y-1 text-sm text-neutral-300">
                  <li>
                    {p.max_stations == null ? 'Unlimited stations' : `Up to ${p.max_stations} ${p.max_stations === 1 ? 'station' : 'stations'}`}
                  </li>
                  <li>
                    {p.max_chargers == null ? 'Unlimited chargers' : `Up to ${p.max_chargers} chargers`}
                  </li>
                </ul>
                {p.contact_only || !p.price_pesewas ? (
                  <p className="mt-4 text-sm text-neutral-400">
                    Contact EcoCharge to set up this plan.
                  </p>
                ) : (
                  <form action={startSubscriptionPayment} className="mt-4">
                    <input type="hidden" name="planKey" value={p.key} />
                    <button
                      type="submit"
                      className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
                    >
                      {isCurrent ? 'Renew for another year' : `Pay ${fmtGhs(p.price_pesewas)}`}
                    </button>
                  </form>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
