import { AlertCircle, Globe, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { BrandMark } from '@/features/shell/Logo'
import { ApiError } from '@/lib/api'

import { useLogin } from './api'

export function LoginPage() {
  const { t, i18n } = useTranslation()
  const login = useLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    login.mutate({ email, password })
  }

  const error = login.error
  const errorKey =
    error instanceof ApiError && error.status === 429
      ? 'login.rateLimited'
      : error instanceof ApiError && error.status === 401
        ? 'login.invalid'
        : 'login.failed'

  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel (decorative: hidden on small screens) */}
      <section aria-hidden className="relative hidden overflow-hidden bg-nav bg-cover bg-center p-12 text-white lg:flex lg:flex-col"
        style={{ backgroundImage: 'url(/brand/hero-navy.svg)' }}>
        <img src="/brand/logo-tagline-reversed.svg" alt="" className="relative h-14 w-auto self-start" />
        <div className="relative my-auto max-w-md">
          <h2 className="font-heading text-4xl leading-tight font-bold tracking-tight">{t('login.tagline')}</h2>
          <span className="mt-5 block h-[3px] w-10 bg-[#0066FF]" />
          <p className="mt-5 text-base leading-relaxed text-white/80">{t('login.pitch')}</p>
          <ul className="mt-8 flex flex-col gap-3.5 text-sm text-white/90">
            {(['f1', 'f2', 'f3'] as const).map((k, i) => (
              <li key={k} className="flex animate-fade-up items-center gap-3" style={{ animationDelay: `${150 + i * 90}ms` }}>
                <span className={i === 0 ? 'size-2.5 shrink-0 bg-[#00D2FF]' : 'size-2.5 shrink-0 bg-[#0066FF]'} />
                {t(`login.${k}`)}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/60">© SDG Consulting Algérie</p>
      </section>

      {/* Form */}
      <section className="relative flex flex-col items-center justify-center px-6 py-12">
        <label className="absolute end-4 top-4 flex items-center gap-1.5 text-sm text-muted-foreground">
          <Globe className="size-4" aria-hidden />
          <select aria-label={t('app.language')} value={i18n.language} onChange={(e) => void i18n.changeLanguage(e.target.value)}
            className="min-h-11 cursor-pointer appearance-none rounded-lg bg-transparent px-2 font-medium hover:bg-muted">
            <option value="fr">Français</option><option value="en">English</option><option value="ar">العربية</option>
          </select>
        </label>
        <form onSubmit={onSubmit} className="flex w-full max-w-sm animate-fade-up flex-col gap-5">
          <div className="mb-2 flex flex-col gap-3">
            <BrandMark className="size-10 text-nav lg:hidden dark:text-white" />
            <h1 className="page-title">{t('login.welcome')}</h1>
            <p className="text-sm text-muted-foreground">{t('login.title')}</p>
          </div>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('login.email')}
            <input type="email" required autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)}
              className="field font-normal" placeholder={t('login.emailPlaceholder')} dir="ltr" />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('login.password')}
            <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)}
              className="field font-normal" dir="ltr" />
          </label>
          {error && (
            <p role="alert" className="flex animate-fade-in items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              <AlertCircle className="size-4 shrink-0" aria-hidden />
              {t(errorKey)}
            </p>
          )}
          <Button type="submit" disabled={login.isPending} className="mt-1 h-11">
            {login.isPending && <Loader2 className="size-4 animate-spin" aria-hidden />}
            {t('login.submit')}
          </Button>
        </form>
      </section>
    </main>
  )
}
