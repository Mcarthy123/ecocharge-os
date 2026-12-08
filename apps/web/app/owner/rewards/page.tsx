export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'

// "value" is what the database accepts (see the owner_rewards prize_type rule).
// "label" is what the owner sees on screen.
const PRIZE_TYPES = [
  {
    value: 'free_reservation',
    label: 'Free reservation',
    hint: 'The driver books a charger at your station without the reservation fee.',
  },
  {
    value: 'priority_reservation',
    label: 'Priority reservation',
    hint: 'The driver jumps the queue on their next reservation at your station.',
  },
  {
    value: 'custom_voucher',
    label: 'Your own prize',
    hint: 'Anything you give in person: a free coffee, an e-bike, a motorbike. The driver shows a code and you hand it over.',
  },
]

const prizeLabel = (value: string) => PRIZE_TYPES.find((p) => p.value === value)?.label ?? value

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', {
    timeZone: 'Africa/Accra',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })

// Finds the organization the signed-in user owns (same rule as the other owner pages).
async function getOwnerOrg() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { supabase, orgId: null as string | null }

  const { data: membership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  return { supabase, orgId: ((membership as any)?.organization_id ?? null) as string | null }
}

async function createReward(formData: FormData) {
  'use server'

  const fail = (message: string): never =>
    redirect('/owner/rewards?error=' + encodeURIComponent(message))

  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const name = String(formData.get('name') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const prizeType = String(formData.get('prizeType') ?? '')
  const pointsCost = Number(formData.get('pointsCost'))
  const stockRaw = String(formData.get('stockLimit') ?? '').trim()
  const endDate = String(formData.get('endDate') ?? '').trim()

  if (name.length < 3 || name.length > 80) {
    fail('Give the reward a name of 3 to 80 characters.')
  }
  if (description.length > 300) {
    fail('Keep the description under 300 characters.')
  }
  if (!PRIZE_TYPES.some((p) => p.value === prizeType)) {
    fail('Choose a prize type.')
  }
  if (!Number.isInteger(pointsCost) || pointsCost < 50 || pointsCost > 100000) {
    fail('Points cost must be a whole number from 50 to 100,000.')
  }

  let stockLimit: number | null = null
  if (stockRaw !== '') {
    stockLimit = Number(stockRaw)
    if (!Number.isInteger(stockLimit) || stockLimit < 1) {
      fail('How many can be won must be a whole number of 1 or more, or left empty.')
    }
  }

  // Ghana has no daylight saving, so the end of the chosen day is the same in UTC.
  let endsAt: string | null = null
  if (endDate !== '') {
    const end = new Date(endDate + 'T23:59:59Z')
    if (Number.isNaN(end.getTime()) || end.getTime() <= Date.now()) {
      fail('The end date must be in the future.')
    }
    endsAt = end.toISOString()
  }

  const { error } = await supabase.from('owner_rewards').insert({
    organization_id: orgId,
    name,
    description: description || null,
    prize_type: prizeType,
    points_cost: pointsCost,
    stock_limit: stockLimit,
    ends_at: endsAt,
  })
  if (error) {
    fail('Could not save the reward: ' + error.message)
  }

  revalidatePath('/owner/rewards')
  redirect('/owner/rewards?added=' + encodeURIComponent(name))
}

async function setRewardActive(formData: FormData) {
  'use server'

  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const id = String(formData.get('id') ?? '')
  const makeActive = String(formData.get('makeActive') ?? '') === 'true'

  const { error } = await supabase
    .from('owner_rewards')
    .update({ is_active: makeActive, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('organization_id', orgId)
  if (error) {
    redirect('/owner/rewards?error=' + encodeURIComponent('Could not update the reward: ' + error.message))
  }

  revalidatePath('/owner/rewards')
  redirect('/owner/rewards')
}

export default async function OwnerRewardsPage({
  searchParams,
}: {
  searchParams: { added?: string; error?: string }
}) {
  const { supabase, orgId } = await getOwnerOrg()
  if (!orgId) redirect('/owner/onboarding')

  const { data } = await supabase
    .from('owner_rewards')
    .select('id, name, description, prize_type, points_cost, stock_limit, ends_at, is_active, created_at')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
  const rewards: any[] = data ?? []

  const inputClass =
    'w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-base outline-none focus:border-accent sm:text-sm'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Rewards</h1>
        <p className="text-sm text-neutral-400">
          Create prizes that drivers can win with their EcoPoints at your stations.
        </p>
      </div>

      {searchParams.added && (
        <div className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          Reward &quot;{searchParams.added}&quot; saved.
        </div>
      )}
      {searchParams.error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {searchParams.error}
        </div>
      )}

      <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-3 text-sm text-yellow-400">
        Rewards you save here are not yet shown to drivers. Sending them to the driver app is the
        next step we are building.
      </div>

      <section className="space-y-3 rounded-lg border border-neutral-800 p-4">
        <h2 className="text-sm font-semibold">Create a reward</h2>
        <form action={createReward} className="space-y-3">
          <input
            name="name"
            required
            maxLength={80}
            placeholder="Reward name, for example Free coffee with your charge"
            className={inputClass}
          />
          <textarea
            name="description"
            maxLength={300}
            rows={2}
            placeholder="Short description (optional)"
            className={inputClass}
          />
          <div>
            <label className="mb-1 block text-xs font-medium text-neutral-400">Prize type</label>
            <select name="prizeType" defaultValue="custom_voucher" className={inputClass}>
              {PRIZE_TYPES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <ul className="mt-2 space-y-1 text-xs text-neutral-500">
              {PRIZE_TYPES.map((p) => (
                <li key={p.value}>
                  <span className="text-neutral-300">{p.label}:</span> {p.hint}
                </li>
              ))}
            </ul>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-400">
                Points needed
              </label>
              <input
                name="pointsCost"
                type="number"
                min="50"
                max="100000"
                step="1"
                required
                placeholder="For example 1500"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-400">
                How many can be won
              </label>
              <input
                name="stockLimit"
                type="number"
                min="1"
                step="1"
                placeholder="Empty means no limit"
                className={inputClass}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-neutral-400">Ends on</label>
              <input name="endDate" type="date" className={inputClass} />
            </div>
          </div>
          <p className="text-xs text-neutral-500">
            You give the prize yourself. EcoCharge does not pay for it. Money prizes are not
            available yet.
          </p>
          <button
            type="submit"
            className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted sm:w-auto"
          >
            Save reward
          </button>
        </form>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold">Your rewards</h2>
        {rewards.length === 0 ? (
          <p className="text-sm text-neutral-500">You have not created any rewards yet.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-md border border-neutral-800">
            {rewards.map((r) => {
              const ended = r.ends_at && new Date(r.ends_at).getTime() <= Date.now()
              return (
                <div key={r.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{r.name}</p>
                    <p className="text-xs text-neutral-500">
                      {prizeLabel(r.prize_type)} · {r.points_cost.toLocaleString('en-GB')} points
                      {r.stock_limit != null ? ` · ${r.stock_limit} available` : ' · no limit'}
                      {r.ends_at ? ` · ends ${fmtDate(r.ends_at)}` : ''}
                    </p>
                    {r.description && (
                      <p className="mt-1 text-xs text-neutral-400">{r.description}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    <span
                      className={
                        'rounded-full px-2 py-0.5 text-xs ' +
                        (ended
                          ? 'bg-neutral-800 text-neutral-400'
                          : r.is_active
                            ? 'bg-accent/20 text-accent'
                            : 'bg-yellow-500/20 text-yellow-400')
                      }
                    >
                      {ended ? 'Ended' : r.is_active ? 'Active' : 'Paused'}
                    </span>
                    {!ended && (
                      <form action={setRewardActive}>
                        <input type="hidden" name="id" value={r.id} />
                        <input type="hidden" name="makeActive" value={r.is_active ? 'false' : 'true'} />
                        <button
                          type="submit"
                          className="text-xs text-neutral-400 underline hover:text-neutral-200"
                        >
                          {r.is_active ? 'Pause' : 'Resume'}
                        </button>
                      </form>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
