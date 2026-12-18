import { app, BrowserWindow, shell } from 'electron'
import { join } from 'path'
import { initDatabase } from './db'
import { registerHandlers } from './ipc'
import { registerOrderHandlers } from './orders'
import { registerSettingsHandlers } from './settings'
import { registerDeliveryHandlers } from './deliveries'
import { registerInvoiceHandlers } from './invoices'
import { registerDemoHandlers } from './demo'
import { registerClientHandlers } from './clients'
import { installGuard, registerAuthHandlers } from './auth'

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    show: false,
    autoHideMenuBar: true,
    title: 'Gestion de stock',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true, // l'interface n'accède jamais à Node directement
      nodeIntegration: false
    }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.env['ELECTRON_RENDERER_URL']) win.loadURL(process.env['ELECTRON_RENDERER_URL'])
  else win.loadFile(join(__dirname, '../renderer/index.html'))
}

app.whenReady().then(() => {
  initDatabase() // crée la base + applique le schéma au premier lancement
  installGuard() // doit précéder tous les enregistrements IPC
  registerAuthHandlers()
  registerHandlers()
  registerOrderHandlers()
  registerDeliveryHandlers()
  registerClientHandlers()
  registerDemoHandlers()
  registerInvoiceHandlers()
  registerSettingsHandlers()
  createWindow()
  app.on('activate', () => BrowserWindow.getAllWindows().length === 0 && createWindow())
})

app.on('window-all-closed', () => process.platform !== 'darwin' && app.quit())
