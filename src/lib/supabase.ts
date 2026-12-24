import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const sleutel = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export const isIngesteld = Boolean(url && sleutel)

// De client bewaart de anonieme login in localStorage: zo blijf je na herladen dezelfde speler.
export const supabase: SupabaseClient = isIngesteld ? createClient(url!, sleutel!) : (null as never)

let aanmelding: Promise<void> | null = null

/** Zorgt voor een (anonieme) login; gelijktijdige aanroepen delen dezelfde poging. */
export function meldAan(): Promise<void> {
  aanmelding ??= (async () => {
    const { data } = await supabase.auth.getSession()
    if (data.session) return
    const { error } = await supabase.auth.signInAnonymously()
    if (error) throw error
  })().catch((e) => {
    aanmelding = null
    throw e
  })
  return aanmelding
}

export function foutmelding(e: unknown): string {
  const { message = '', code = '' } = (e ?? {}) as { message?: string; code?: string }
  if (code === 'anonymous_provider_disabled')
    return 'Anoniem inloggen staat uit in Supabase. Zet het aan via Authentication > Sign In / Providers.'
  if (code === 'PGRST202' || code === 'PGRST205')
    return 'De database is nog niet ingericht. Voer supabase/schema.sql uit in de SQL Editor.'
  if (/failed to fetch|network|load failed/i.test(message))
    return 'Geen verbinding met de server. Controleer je internet en of je Supabase-project niet gepauzeerd is.'
  return message || 'Er ging iets mis. Probeer het opnieuw.'
}
