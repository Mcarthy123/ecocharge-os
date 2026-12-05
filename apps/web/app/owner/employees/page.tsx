export const dynamic = 'force-dynamic'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { createClient as createAdminClient } from '@supabase/supabase-js'
import { inviteEmployee, removeEmployee } from '@/lib/actions/employees'

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  manager: 'Station Manager',
  fleet_manager: 'Fleet Manager',
  driver: 'Driver',
}

const ROLE_STYLES: Record<string, string> = {
  owner: 'bg-accent/15 text-accent',
  manager: 'bg-blue-500/15 text-blue-400',
  fleet_manager: 'bg-yellow-500/15 text-yellow-400',
  driver: 'bg-base-800 text-neutral-300',
}

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: { added?: string; removed?: string; error?: string }
}) {
  const supabase = createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data: ownerMembership } = await supabase
    .from('organization_members')
    .select('organization_id')
    .eq('user_id', user!.id)
    .eq('role', 'owner')
    .limit(1)
    .maybeSingle()

  if (!ownerMembership) redirect('/onboarding')

  const { data: members } = await supabase
    .from('organization_members')
    .select('id, role, user_id, profiles(full_name)')
    .eq('organization_id', ownerMembership.organization_id)
    .order('role', { ascending: true })

  // Look up each person's email so the owner can tell who is who.
  const emailByUser = new Map<string, string>()
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL && members?.length) {
    const admin = createAdminClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { persistSession: false } }
    )
    await Promise.all(
      members.map(async (m: any) => {
        try {
          const { data } = await admin.auth.admin.getUserById(m.user_id)
          if (data?.user?.email) emailByUser.set(m.user_id, data.user.email)
        } catch (_e) {}
      })
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">Employees</h1>
        <p className="text-sm text-neutral-400">
          Add the people who help you run your stations. They sign up for their own EcoCharge OS
          account first, then you add them here with their email address.
        </p>
      </div>

      {searchParams.added && (
        <p className="rounded-lg border border-accent/40 bg-accent/10 p-3 text-sm text-accent">
          {searchParams.added} has been added to your team. They will see their pages the next time
          they log in.
        </p>
      )}
      {searchParams.removed && (
        <p className="rounded-lg border border-neutral-700 bg-base-900 p-3 text-sm text-neutral-300">
          Team member removed.
        </p>
      )}
      {searchParams.error && (
        <p className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          {searchParams.error}
        </p>
      )}

      <div className="rounded-xl border border-neutral-800 bg-base-900 p-4">
        <h2 className="mb-3 text-sm font-medium">Add a team member</h2>
        <form action={inviteEmployee} className="space-y-3">
          <input type="hidden" name="organizationId" value={ownerMembership.organization_id} />
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">Their email</span>
            <input
              type="email"
              name="email"
              required
              placeholder="manager@example.com"
              className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-3 text-base outline-none focus:border-accent"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">Role</span>
            <select
              name="role"
              defaultValue="manager"
              className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-3 text-base outline-none focus:border-accent"
            >
              <option value="manager">Station Manager</option>
              <option value="fleet_manager">Fleet Manager</option>
              <option value="driver">Driver</option>
            </select>
          </label>
          <button
            type="submit"
            className="w-full rounded-lg bg-accent px-3 py-3 text-base font-medium text-base-950 hover:bg-accent-muted"
          >
            Add to my team
          </button>
        </form>
      </div>

      <div>
        <h2 className="mb-2 text-sm font-medium text-neutral-300">Your team</h2>
        {!members || members.length === 0 ? (
          <p className="text-sm text-neutral-500">No one here yet.</p>
        ) : (
          <div className="divide-y divide-neutral-800 rounded-xl border border-neutral-800 bg-base-900">
            {members.map((member: any) => {
              const isYou = member.user_id === user!.id
              const canRemove = member.role !== 'owner' && !isYou
              return (
                <div key={member.id} className="flex items-center justify-between gap-3 p-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {member.profiles?.full_name ?? 'Unnamed user'}
                      {isYou && <span className="ml-2 text-xs font-normal text-neutral-500">(you)</span>}
                    </p>
                    {emailByUser.get(member.user_id) && (
                      <p className="truncate text-xs text-neutral-500">{emailByUser.get(member.user_id)}</p>
                    )}
                    <span
                      className={
                        'mt-1 inline-block rounded-full px-2 py-0.5 text-xs ' +
                        (ROLE_STYLES[member.role] ?? 'bg-base-800 text-neutral-300')
                      }
                    >
                      {ROLE_LABELS[member.role] ?? member.role}
                    </span>
                  </div>
                  {canRemove && (
                    <form action={removeEmployee}>
                      <input type="hidden" name="memberId" value={member.id} />
                      <button
                        type="submit"
                        className="rounded-md border border-neutral-700 px-3 py-2 text-sm text-neutral-300 hover:bg-base-800"
                      >
                        Remove
                      </button>
                    </form>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
