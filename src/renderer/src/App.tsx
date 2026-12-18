import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowLeftRight, Boxes, UserCog, LayoutDashboard, LogOut, Settings, Tags, Truck, PackageCheck, Receipt, UserRound, Users } from 'lucide-react'
import { cn, unwrap } from './lib/utils'
import { AuthContext } from './lib/auth'
import { Avatar } from './components'
import ProfileDialog from './pages/ProfileDialog'
import LoginPage from './pages/LoginPage'
import DashboardPage from './pages/DashboardPage'
import ArticlesPage from './pages/ArticlesPage'
import MovementsPage from './pages/MovementsPage'
import ReferentialsPage from './pages/ReferentialsPage'
import ClientsPage from './pages/ClientsPage'
import InvoicesPage from './pages/InvoicesPage'
import DeliveriesPage from './pages/DeliveriesPage'
import OrdersPage from './pages/OrdersPage'
import SettingsPage from './pages/SettingsPage'
import UsersPage from './pages/UsersPage'
import { ROLE_LABEL, type AuthStatus, type CompanySettings, type User } from '@shared/types'

export type Notify = (msg: string, kind?: 'ok' | 'error') => void
export type Page = 'dashboard' | 'articles' | 'movements' | 'orders' | 'deliveries' | 'invoices' | 'clients' | 'referentials' | 'users' | 'settings'

const NAV: { id: Page; label: string; icon: typeof Boxes; adminOnly?: boolean }[] = [
  { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
  { id: 'articles', label: 'Articles', icon: Boxes },
  { id: 'movements', label: 'Mouvements', icon: ArrowLeftRight },
  { id: 'orders', label: 'Bons de commande', icon: Truck },
  { id: 'deliveries', label: 'Bons de livraison', icon: PackageCheck },
  { id: 'invoices', label: 'Factures', icon: Receipt },
  { id: 'clients', label: 'Clients', icon: UserRound },
  { id: 'referentials', label: 'Catégories & fournisseurs', icon: Tags },
  { id: 'users', label: 'Utilisateurs', icon: Users, adminOnly: true },
  { id: 'settings', label: 'Paramètres', icon: Settings, adminOnly: true }
]

export default function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null)
  const [page, setPage] = useState<Page>('dashboard')
  const [profileOpen, setProfileOpen] = useState(false)
  const [invoiceToOpen, setInvoiceToOpen] = useState<number | null>(null)
  const openInvoice = useCallback((id: number) => { setInvoiceToOpen(id); setPage('invoices') }, [])
  const invoiceOpened = useCallback(() => setInvoiceToOpen(null), [])
  const [companyName, setCompanyName] = useState('')
  const [toast, setToast] = useState<{ msg: string; kind: 'ok' | 'error' } | null>(null)
  const notify: Notify = useCallback((msg, kind = 'ok') => {
    setToast({ msg, kind })
    setTimeout(() => setToast(null), 4000)
  }, [])

  useEffect(() => { unwrap<AuthStatus>(window.api.auth.status()).then(setAuth) }, [])

  const user = auth?.user ?? null
  const userId = user?.id
  useEffect(() => {
    if (userId) unwrap<CompanySettings>(window.api.settings.get()).then((c) => setCompanyName(c.name)).catch(() => {})
  }, [userId])
  const ctx = useMemo(() => user && ({
    user,
    logout: async () => { await window.api.auth.logout(); setPage('dashboard'); setAuth({ hasUsers: true, user: null }) },
    editProfile: () => setProfileOpen(true)
  }), [user])

  if (!auth) return null
  if (!user || !ctx) return <LoginPage firstRun={!auth.hasUsers} onLogged={(u: User) => setAuth({ hasUsers: true, user: u })} />

  return (
    <AuthContext.Provider value={ctx}>
      <div className="flex h-full">
        <aside className="flex w-60 shrink-0 flex-col bg-sidebar p-3 text-white">
          <div className="mb-6 flex items-center gap-2 px-2 pt-2 text-lg font-semibold">
            <Boxes className="shrink-0 text-primary" />
            <div className="min-w-0"><div>Gestion de stock</div>
              {companyName && <div className="truncate text-xs font-normal text-white/60">{companyName}</div>}</div>
          </div>
          <nav className="space-y-1">
            {NAV.filter((n) => !n.adminOnly || user.role === 'admin').map(({ id, label, icon: Icon }) => (
              <button key={id} onClick={() => setPage(id)}
                className={cn('flex w-full items-center gap-3 rounded-md px-3 py-2 text-left text-sm transition-colors',
                  page === id ? 'bg-primary text-primary-foreground' : 'text-white/70 hover:bg-white/10 hover:text-white')}>
                <Icon size={18} /> {label}
              </button>
            ))}
          </nav>
          <div className="mt-auto border-t border-white/10 pt-3">
            <button onClick={ctx.editProfile} title="Modifier mon profil" className="mb-1 flex w-full items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-white/10">
              <Avatar name={user.fullName} src={user.avatar} size={40} />
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{user.fullName}</span>
                <span className="block text-xs text-white/50">{ROLE_LABEL[user.role]}</span>
              </span>
            </button>
            <button onClick={ctx.editProfile} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-white/70 hover:bg-white/10 hover:text-white"><UserCog size={16} /> Mon profil</button>
            <button onClick={ctx.logout} className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-white/70 hover:bg-white/10 hover:text-white"><LogOut size={16} /> Se déconnecter</button>
          </div>
        </aside>
        <main className="min-w-0 flex-1 overflow-auto p-6">
          {/* Chaque page est remontée au changement d'onglet : données toujours à jour. */}
          {page === 'dashboard' && <DashboardPage notify={notify} go={setPage} />}
          {page === 'articles' && <ArticlesPage notify={notify} />}
          {page === 'movements' && <MovementsPage notify={notify} />}
          {page === 'orders' && <OrdersPage notify={notify} />}
          {page === 'deliveries' && <DeliveriesPage notify={notify} openInvoice={openInvoice} />}
          {page === 'invoices' && <InvoicesPage notify={notify} openId={invoiceToOpen} onOpened={invoiceOpened} />}
          {page === 'clients' && <ClientsPage notify={notify} />}
          {page === 'referentials' && <ReferentialsPage notify={notify} />}
          {page === 'users' && user.role === 'admin' && <UsersPage notify={notify} />}
          {page === 'settings' && user.role === 'admin' && <SettingsPage notify={notify} onSaved={(c) => setCompanyName(c.name)} />}
        </main>
        {profileOpen && (
          <ProfileDialog user={user} notify={notify} onClose={() => setProfileOpen(false)}
            onSaved={(u) => { setAuth({ hasUsers: true, user: u }); setProfileOpen(false) }} />
        )}
        {toast && (
          <div className={cn('fixed bottom-5 right-5 z-[60] max-w-sm rounded-md px-4 py-3 text-sm text-white shadow-soft',
            toast.kind === 'ok' ? 'bg-success' : 'bg-destructive')}>{toast.msg}</div>
        )}
      </div>
    </AuthContext.Provider>
  )
}
