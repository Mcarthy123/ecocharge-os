export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { getUserContext } from '@/lib/auth/getUserContext'
import { setPayoutAccountStatus } from '@/lib/actions/admin-payouts'

const fmtGhs = (pesewas: number) =>
  `GH₵${(pesewas / 100).toLocaleString('en-GB', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`

const BADGE: Record<string, string> = {
  pending: 'bg-yellow-500/20 text-yellow-400',
  verified: 'bg-accent/20 text-accent',
  rejected: 'bg-red-500/20 text-red-400',
}

export default async function AdminPayoutsPage() {
  const ctx = await getUserContext()
  if (!ctx || ctx.platformRole !== 'platform_admin') redirect('/unauthorized')

  const db = createAdminClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )

  const [accountsRes, earningsRes] = await Promise.all([
    db
      .from('payout_accounts')
      .select('id, organization_id, payout_type, bank_code, account_number, account_name, status, updated_at, organizations(name)')
      .order('updated_at', { ascending: false })
      .limit(500),
    db.from('owner_earnings').select('organization_id, owner_pesewas').eq('status', 'unpaid').limit(5000),
  ])
  for (const r of [accountsRes, earningsRes]) {
    if (r.error) console.error('admin payouts query failed:', r.error.message)
  }

  const accounts: any[] = accountsRes.data ?? []
  const unpaidByOrg = new Map<string, number>()
  for (const e of (earningsRes.data ?? []) as any[]) {
    unpaidByOrg.set(e.organization_id, (unpaidByOrg.get(e.organization_id) ?? 0) + e.owner_pesewas)
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold">Payout accounts</h1>
        <p className="text-sm text-neutral-400">
          Confirm each owner&apos;s payout account before any money is sent to it. Check the name and
          the last digits with the owner.
        </p>
      </div>

      {accounts.length === 0 ? (
        <p className="text-sm text-neutral-500">No owner has added payout details yet.</p>
      ) : (
        <div className="divide-y divide-neutral-800 rounded-lg border border-neutral-800">
          {accounts.map((a) => {
            const org = Array.isArray(a.organizations) ? a.organizations[0] : a.organizations
            const unpaid = unpaidByOrg.get(a.organization_id) ?? 0
            return (
              <div key={a.id} className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium">{org?.name ?? 'Unknown business'}</p>
                    <p className="text-sm text-neutral-300">{a.account_name}</p>
                    <p className="text-xs text-neutral-500">
                      {a.payout_type === 'bank' ? 'Bank' : 'Mobile money'} · {a.bank_code} · ••••
                      {String(a.account_number).slice(-4)}
                    </p>
                    <p className="mt-1 text-xs text-neutral-500">Unpaid earnings: {fmtGhs(unpaid)}</p>
                  </div>
                  <span className={'rounded-full px-2 py-0.5 text-xs ' + (BADGE[a.status] ?? '')}>
                    {a.status}
                  </span>
                </div>

                <form action={setPayoutAccountStatus} className="flex flex-wrap gap-2">
                  <input type="hidden" name="accountId" value={a.id} />
                  {a.status !== 'verified' && (
                    <button
                      type="submit"
                      name="status"
                      value="verified"
                      className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-base-950 hover:bg-accent-muted"
                    >
                      Confirm
                    </button>
                  )}
                  {a.status !== 'rejected' && (
                    <button
                      type="submit"
                      name="status"
                      value="rejected"
                      className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-base-800"
                    >
                      Reject
                    </button>
                  )}
                  {a.status !== 'pending' && (
                    <button
                      type="submit"
                      name="status"
                      value="pending"
                      className="rounded-md border border-neutral-700 px-3 py-1.5 text-sm hover:bg-base-800"
                    >
                      Set back to pending
                    </button>
                  )}
                </form>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
