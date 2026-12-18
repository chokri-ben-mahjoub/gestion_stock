import { useEffect, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react'
import { X } from 'lucide-react'
import { cn } from './lib/utils'

export function Button({ variant = 'default', size = 'default', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'default' | 'outline' | 'ghost' | 'destructive'; size?: 'default' | 'sm' | 'icon'
}) {
  return (
    <button
      {...p}
      className={cn(
        'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
        variant === 'default' && 'bg-primary text-primary-foreground shadow-sm hover:bg-primary/90',
        variant === 'outline' && 'border border-input bg-card hover:bg-muted',
        variant === 'ghost' && 'hover:bg-muted',
        variant === 'destructive' && 'bg-destructive text-white hover:bg-destructive/90',
        size === 'default' && 'h-10 px-4', size === 'sm' && 'h-8 px-3', size === 'icon' && 'h-8 w-8',
        className
      )}
    />
  )
}

const field = 'h-10 w-full rounded-md border border-input bg-card px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cn(field, p.className)} />
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cn(field, p.className)} />

export const Field = ({ label, children, className }: { label: string; children: ReactNode; className?: string }) => (
  <label className={cn('block space-y-1', className)}>
    <span className="text-xs font-medium text-muted-foreground">{label}</span>
    {children}
  </label>
)

export function Badge({ tone, children }: { tone: 'success' | 'warning' | 'destructive' | 'muted'; children: ReactNode }) {
  const t = { success: 'bg-success/15 text-success', warning: 'bg-warning/15 text-warning', destructive: 'bg-destructive/15 text-destructive', muted: 'bg-muted text-muted-foreground' }
  return <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-medium', t[tone])}>{children}</span>
}

const modalStack: symbol[] = []

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    // Pile des fenêtres ouvertes : Échap ne ferme que celle du dessus.
    const me = Symbol()
    modalStack.push(me)
    const k = (e: KeyboardEvent) => e.key === 'Escape' && modalStack[modalStack.length - 1] === me && onClose()
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('keydown', k)
      modalStack.splice(modalStack.indexOf(me), 1)
    }
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cn('w-full rounded-lg bg-card p-6 shadow-soft', wide ? 'max-w-3xl' : 'max-w-xl')}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Fermer"><X size={18} /></Button>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Photo de profil ronde, ou initiales sur fond coloré quand il n'y a pas de photo. */
export function Avatar({ name, src, size = 36, className }: { name: string; src?: string | null; size?: number; className?: string }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?'
  const style = { width: size, height: size, fontSize: size * 0.4 }
  return src
    ? <img src={src} alt={name} style={style} className={cn('shrink-0 rounded-full object-cover', className)} />
    : <span style={style} className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-primary font-semibold text-primary-foreground', className)}>{initials}</span>
}

export const PageHeader = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mb-5 flex items-center justify-between gap-3">
    <h1 className="text-2xl font-semibold">{title}</h1>
    <div className="flex items-center gap-2">{children}</div>
  </div>
)

export const Card = ({ className, ...p }: React.HTMLAttributes<HTMLDivElement>) => (
  <div {...p} className={cn('rounded-lg border bg-card shadow-soft', className)} />
)
