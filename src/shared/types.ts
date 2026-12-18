export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export interface Category { id: number; name: string; articleCount: number }
export interface Supplier { id: number; name: string; phone: string | null; email: string | null; address: string | null; articleCount: number }
export interface SupplierInput { name: string; phone: string; email: string; address: string }

export interface Article {
  id: number
  code: string
  name: string
  categoryId: number | null
  categoryName: string | null
  supplierId: number | null
  supplierName: string | null
  unit: string
  purchasePrice: number
  salePrice: number
  stock: number
  minStock: number
  location: string | null
}
export interface ArticleInput {
  code: string
  name: string
  categoryId: number | null
  supplierId: number | null
  unit: string
  purchasePrice: number
  salePrice: number
  minStock: number
  location: string
  /** Stock de départ (création uniquement). */
  initialStock?: number
}

export type MovementType = 'entree' | 'sortie' | 'ajustement' | 'inventaire'
export interface Movement {
  id: number
  articleId: number
  code: string
  name: string
  unit: string
  type: MovementType
  quantity: number
  stockAfter: number
  note: string | null
  userName: string | null
  createdAt: string
}
/** entree/sortie : quantité positive saisie ; inventaire : quantité comptée ; ajustement : écart signé. */
export interface MovementInput { articleId: number; type: MovementType; quantity: number; note: string }

export interface Dashboard {
  articles: number
  stockValue: number
  outOfStock: number
  lowStock: number
  low: Article[]
  recent: Movement[]
}

export type Role = 'admin' | 'gestionnaire' | 'lecteur'
export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrateur', gestionnaire: 'Gestionnaire', lecteur: 'Lecture seule' }
export interface User { id: number; username: string; fullName: string; role: Role; active: boolean; avatar: string | null }
/** Modification de son propre profil (le rôle et l'état du compte ne s'y changent pas). */
export interface ProfileInput { fullName: string; username: string; avatar: string | null }
export interface UserInput { username: string; fullName: string; role: Role; active: boolean; password?: string }
export interface AuthStatus { hasUsers: boolean; user: User | null }

export type OrderStatus = 'brouillon' | 'envoyee' | 'partielle' | 'recue' | 'annulee'
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  brouillon: 'Brouillon', envoyee: 'Envoyée', partielle: 'Reçue partiellement', recue: 'Reçue', annulee: 'Annulée'
}
export interface OrderSummary {
  id: number; number: string; supplierId: number; supplierName: string; status: OrderStatus
  expectedDate: string | null; total: number; lineCount: number; createdAt: string; userName: string | null
}
export interface OrderLine { id: number; articleId: number; code: string; name: string; unit: string; quantity: number; received: number; unitPrice: number }
export interface Order extends OrderSummary { note: string | null; lines: OrderLine[] }
export interface OrderLineInput { articleId: number; quantity: number; unitPrice: number }
export interface OrderInput { supplierId: number; expectedDate: string; note: string; lines: OrderLineInput[] }

/** Identité de la société, affichée en en-tête des documents imprimés. */
export interface CompanySettings { name: string; address: string; phone: string; email: string; taxId: string; logo: string; stamp: string }
export const EMPTY_COMPANY: CompanySettings = { name: '', address: '', phone: '', email: '', taxId: '', logo: '', stamp: '' }

export type DeliveryStatus = 'brouillon' | 'livre' | 'annule'
export const DELIVERY_STATUS_LABEL: Record<DeliveryStatus, string> = { brouillon: 'Brouillon', livre: 'Livré', annule: 'Annulé' }
export interface DeliverySummary {
  id: number; number: string; recipientName: string; status: DeliveryStatus; lineCount: number
  createdAt: string; deliveredAt: string | null; userName: string | null
  /** Dernière facture non annulée créée depuis ce bon. */
  invoiceId: number | null; invoiceNumber: string | null; invoiceStatus: InvoiceStatus | null
}
export interface DeliveryLine { id: number; articleId: number; code: string; name: string; unit: string; quantity: number }
export interface Delivery extends DeliverySummary { clientId: number | null; recipientAddress: string | null; recipientPhone: string | null; note: string | null; lines: DeliveryLine[] }
export interface DeliveryInput {
  clientId: number | null; recipientName: string; recipientAddress: string; recipientPhone: string; note: string
  lines: { articleId: number; quantity: number }[]
}

export interface Client { id: number; name: string; phone: string | null; email: string | null; address: string | null; taxId: string | null; note: string | null; deliveryCount: number }
export interface ClientInput { name: string; phone: string; email: string; address: string; taxId: string; note: string }

export interface ClientDelivery {
  id: number; number: string; status: DeliveryStatus; createdAt: string; deliveredAt: string | null
  lines: { name: string; unit: string; quantity: number }[]
}
export interface ClientSheet {
  client: Client
  deliveries: ClientDelivery[]
  /** Articles les plus livrés (bons livrés uniquement). */
  topArticles: { code: string; name: string; unit: string; quantity: number }[]
}

/** Nombre d'éléments marqués « démo » dans la base. */
export interface DemoStatus { articles: number; suppliers: number; clients: number; orders: number; deliveries: number }
export interface DemoClearResult { deleted: DemoStatus; kept: DemoStatus }

// ---------- Factures ----------
export type InvoiceStatus = 'brouillon' | 'validee' | 'payee' | 'annulee'
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = { brouillon: 'Brouillon', validee: 'À régler', payee: 'Payée', annulee: 'Annulée' }
export type PaymentMethod = 'especes' | 'cheque' | 'virement' | 'carte'
export const PAYMENT_LABEL: Record<PaymentMethod, string> = { especes: 'Espèces', cheque: 'Chèque', virement: 'Virement', carte: 'Carte bancaire' }
export const VAT_RATES = [0, 7, 13, 19]

export interface InvoiceLine { articleId: number | null; description: string; quantity: number; unitPrice: number; vatRate: number }
export interface InvoiceTotals { ht: number; vat: { rate: number; base: number; amount: number }[]; tva: number; ttc: number }
export interface InvoiceSummary {
  id: number; number: string | null; clientName: string; status: InvoiceStatus; issueDate: string; dueDate: string | null
  totalHt: number; totalTtc: number; createdAt: string
}
export interface Invoice extends InvoiceSummary {
  clientId: number | null; customerAddress: string | null; customerPhone: string | null; customerTaxId: string | null; note: string | null
  paymentMethod: PaymentMethod | null; paidAt: string | null; userName: string | null; lines: InvoiceLine[]; totals: InvoiceTotals
}
export interface InvoiceInput {
  clientId: number | null; customerName: string; customerAddress: string; customerPhone: string; customerTaxId: string
  issueDate: string; dueDate: string; note: string; lines: InvoiceLine[]
}
