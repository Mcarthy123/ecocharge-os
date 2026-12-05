'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'

function BrandMark() {
  return (
    <svg width="44" height="44" viewBox="0 0 40 40" fill="none" aria-hidden="true" className="text-accent">
      <circle cx="20" cy="20" r="17" stroke="currentColor" strokeWidth="3" />
      <path d="M22 9 14 22h6l-2 9 8-13h-6l2-9z" fill="currentColor" />
    </svg>
  )
}

// Signs up a new user with email/password. A profile + wallet row is
// created automatically by the on_auth_user_created DB trigger — no
// need to insert those from the client. Organization membership (which
// role, which org) is assigned separately.
//
// When email confirmation is switched off in Supabase, signUp returns a
// session straight away and we send the person to set up their business.
// If confirmation is ever switched back on, no session comes back and we
// show the "check your email" message instead.
export default function SignupPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [needsEmailConfirm, setNeedsEmailConfirm] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setLoading(true)
    setError(null)

    const supabase = createClient()
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName } },
    })

    if (error) {
      setLoading(false)
      setError(error.message)
      return
    }

    if (data.session) {
      router.push('/onboarding')
      router.refresh()
      return
    }

    setLoading(false)
    setNeedsEmailConfirm(true)
  }

  if (needsEmailConfirm) {
    return (
      <main className="flex min-h-screen items-center justify-center px-6 text-center">
        <div className="w-full max-w-sm">
          <div className="flex justify-center">
            <BrandMark />
          </div>
          <p className="mt-6 text-base text-neutral-200">Check your email to confirm your account, then log in.</p>
          <a href="/login" className="mt-4 inline-block text-sm text-accent hover:underline">
            Go to log in
          </a>
        </div>
      </main>
    )
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center text-center">
          <BrandMark />
          <p className="mt-3 text-sm font-semibold tracking-wide">EcoCharge OS</p>
          <h1 className="mt-6 text-2xl font-semibold">Create your account</h1>
          <p className="mt-1 text-sm text-neutral-400">
            Set up your charging business in a few minutes.
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-2xl border border-neutral-800 bg-base-900 p-6"
        >
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">Full name</span>
              <input
                type="text"
                required
                autoComplete="name"
                placeholder="Your name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-3 text-base outline-none focus:border-accent"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">Email</span>
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="you@business.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-3 text-base outline-none focus:border-accent"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs uppercase tracking-wide text-neutral-500">Password</span>
              <input
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-neutral-800 bg-base-950 px-3 py-3 text-base outline-none focus:border-accent"
              />
            </label>
          </div>

          {error && (
            <p className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-accent px-3 py-3 text-base font-medium text-base-950 hover:bg-accent-muted disabled:opacity-60"
          >
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-neutral-400">
          Already have an account?{' '}
          <a href="/login" className="text-accent hover:underline">
            Log in
          </a>
        </p>
        <p className="mt-8 text-center text-xs text-neutral-600">Powered by EcoCharge Ghana</p>
      </div>
    </main>
  )
}
