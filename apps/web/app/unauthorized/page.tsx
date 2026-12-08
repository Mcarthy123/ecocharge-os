export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'

async function signOut() {
  'use server'
  const supabase = createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

export default async function UnauthorizedPage() {
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold">You don&apos;t have access to this yet</h1>
      <p className="max-w-sm text-sm text-neutral-400">
        Your account isn&apos;t linked to a station, fleet, or admin role. If this seems wrong, you
        may be signed in to the wrong account.
      </p>

      {user?.email && (
        <p className="text-sm text-neutral-300">
          Signed in as <span className="font-medium text-neutral-100">{user.email}</span>
        </p>
      )}

      <div className="flex w-full max-w-sm flex-col gap-2">
        <form action={signOut}>
          <button
            type="submit"
            className="w-full rounded-md bg-accent px-4 py-2 text-sm font-medium text-base-950 hover:bg-accent-muted"
          >
            Log out / switch account
          </button>
        </form>
        <Link
          href="/onboarding"
          className="w-full rounded-md border border-neutral-800 px-4 py-2 text-sm text-neutral-200 hover:border-accent"
        >
          Set up my station business
        </Link>
      </div>

      <p className="max-w-sm text-xs text-neutral-500">
        If you were invited by a business, ask them to add this email address as a member.
      </p>
    </main>
  )
}
