import { redirect } from 'next/navigation'
import { getUserContext } from '@/lib/auth/getUserContext'
import { createOrganization } from '@/lib/actions/organizations'

export const dynamic = 'force-dynamic'

// First screen for a brand-new person who has signed up but does not
// belong to any business yet. It sits outside /owner on purpose, because
// the /owner area is locked to people who already have an owner role.
export default async function OnboardingPage() {
  const ctx = await getUserContext()

  if (!ctx) redirect('/login?next=/onboarding')

  // Anyone who already has a role goes straight to their dashboard,
  // so a second organization is never created by accident.
  if (ctx.accessibleSections.length > 0) redirect(`/${ctx.accessibleSections[0]}`)

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="w-full max-w-sm">
        <h1 className="mb-1 text-lg font-semibold">Set up your business</h1>
        <p className="mb-4 text-sm text-neutral-400">
          This is your charging business. The stations you add will belong to it. Our team
          reviews every new business before it goes live.
        </p>

        <form action={createOrganization} className="space-y-3">
          <input
            type="text"
            name="name"
            required
            placeholder="e.g. Accra Fast Charge Ltd"
            className="w-full rounded-md border border-neutral-800 bg-base-900 px-3 py-2 text-sm outline-none focus:border-accent"
          />
          <button
            type="submit"
            className="w-full rounded-md bg-accent px-3 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
          >
            Create my business
          </button>
        </form>
      </div>
    </main>
  )
}
