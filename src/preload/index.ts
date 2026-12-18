import { contextBridge, ipcRenderer } from 'electron'
import type { InvoiceInput, PaymentMethod, ProfileInput, ClientInput, DeliveryInput, CompanySettings, ArticleInput, OrderInput, MovementInput, SupplierInput, UserInput } from '@shared/types'

// Pont sécurisé : seules ces fonctions sont exposées à l'interface (window.api).
const call = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

const api = {
  articles: {
    list: () => call('articles:list'),
    create: (a: ArticleInput) => call('articles:create', a),
    update: (id: number, a: ArticleInput) => call('articles:update', id, a),
    remove: (id: number) => call('articles:delete', id),
    exportExcel: (ids?: number[]) => call('articles:export', ids)
  },
  movements: {
    list: (articleId?: number) => call('movements:list', articleId),
    add: (m: MovementInput) => call('movements:add', m),
    exportExcel: (articleId?: number) => call('movements:export', articleId)
  },
  categories: {
    list: () => call('categories:list'),
    create: (name: string) => call('categories:create', name),
    exportExcel: () => call('categories:export'),
    rename: (id: number, name: string) => call('categories:rename', id, name),
    remove: (id: number) => call('categories:delete', id)
  },
  suppliers: {
    list: () => call('suppliers:list'),
    exportExcel: () => call('suppliers:export'),
    save: (id: number | null, s: SupplierInput) => call('suppliers:save', id, s),
    remove: (id: number) => call('suppliers:delete', id)
  },
  orders: {
    list: () => call('orders:list'),
    get: (id: number) => call('orders:get', id),
    pdf: (id: number) => call('orders:pdf', id),
    exportExcel: (status?: string) => call('orders:export', status),
    save: (id: number | null, o: OrderInput) => call('orders:save', id, o),
    send: (id: number) => call('orders:send', id),
    receive: (id: number, qty: Record<number, number>, note: string) => call('orders:receive', id, qty, note),
    cancel: (id: number) => call('orders:cancel', id),
    remove: (id: number) => call('orders:delete', id),
    suggest: (supplierId: number) => call('orders:suggest', supplierId)
  },
  invoices: {
    list: () => call('invoices:list'),
    get: (id: number) => call('invoices:get', id),
    save: (id: number | null, i: InvoiceInput) => call('invoices:save', id, i),
    fromDelivery: (deliveryId: number) => call('invoices:fromDelivery', deliveryId),
    validate: (id: number) => call('invoices:validate', id),
    pay: (id: number, method: PaymentMethod) => call('invoices:pay', id, method),
    cancel: (id: number) => call('invoices:cancel', id),
    remove: (id: number) => call('invoices:delete', id),
    pdf: (id: number) => call('invoices:pdf', id)
  },
  clients: {
    list: () => call('clients:list'),
    get: (id: number) => call('clients:get', id),
    pdf: (id: number) => call('clients:pdf', id),
    exportExcel: () => call('clients:export'),
    save: (id: number | null, c: ClientInput) => call('clients:save', id, c),
    remove: (id: number) => call('clients:delete', id)
  },
  deliveries: {
    list: () => call('deliveries:list'),
    get: (id: number) => call('deliveries:get', id),
    save: (id: number | null, d: DeliveryInput) => call('deliveries:save', id, d),
    validate: (id: number) => call('deliveries:validate', id),
    cancel: (id: number) => call('deliveries:cancel', id),
    remove: (id: number) => call('deliveries:delete', id),
    pdf: (id: number) => call('deliveries:pdf', id),
    exportExcel: (status?: string) => call('deliveries:export', status)
  },
  settings: {
    get: () => call('settings:get'),
    save: (c: CompanySettings) => call('settings:save', c)
  },
  auth: {
    status: () => call('auth:status'),
    setup: (u: UserInput) => call('auth:setup', u),
    login: (username: string, password: string) => call('auth:login', username, password),
    logout: () => call('auth:logout'),
    updateProfile: (p: ProfileInput) => call('auth:updateProfile', p),
    changePassword: (oldPw: string, newPw: string) => call('auth:changePassword', oldPw, newPw)
  },
  users: {
    list: () => call('users:list'),
    save: (id: number | null, u: UserInput) => call('users:save', id, u),
    remove: (id: number) => call('users:delete', id)
  },
  dashboard: () => call('dashboard:get'),
  demo: {
    status: () => call('demo:status'),
    load: () => call('demo:load'),
    clear: () => call('demo:clear')
  },
  exportCsv: (kind: 'articles' | 'movements') => call('export:csv', kind)
}

contextBridge.exposeInMainWorld('api', api)
export type Api = typeof api
