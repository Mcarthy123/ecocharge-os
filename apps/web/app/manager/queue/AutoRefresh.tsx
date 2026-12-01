'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'

// Reloads the data on the page every few seconds so the wait times count down by themselves.
export default function AutoRefresh({ seconds = 30 }: { seconds?: number }) {
  const router = useRouter()

  useEffect(() => {
    const id = setInterval(() => router.refresh(), seconds * 1000)
    return () => clearInterval(id)
  }, [router, seconds])

  return null
}
