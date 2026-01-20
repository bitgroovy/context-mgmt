import * as path from 'path';
import { config } from 'dotenv';

// Load environment variables from .env file
config({ path: path.join(__dirname, '..', '..', '.env') });

import { app, BrowserWindow } from 'electron';
import { createSalesAgentWindow, getSalesAgentWindow } from './windows/sales-agent-window';
import { registerSalesHandlers } from './ipc/sales-handlers';
import { initializeSalesMemory, endSalesSession } from './core/memory/sales-session-manager';

// Store main window reference
let mainWindow: BrowserWindow | null = null;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

// Set app name for userData path
// This allows Context Inspector to view Sales Agent data
app.name = 'context-mgmt';

// Ensure single instance to prevent conflicts
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    // Focus existing window if user tries to open another instance
    const window = getSalesAgentWindow();
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
}

// Enable hot reload in development
if (process.env.NODE_ENV !== 'production') {
  // Disable GPU cache to prevent "Access is denied" errors during hot-reload on Windows
  app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');

  try {
    const projectRoot = path.join(__dirname, '..', '..');
    require('electron-reload')(projectRoot, {
      electron: process.execPath,
      awaitWriteFinish: true
    });
    console.log('[Sales Agent] electron-reload watching:', projectRoot);
  } catch (err) {
    console.log('[Sales Agent] electron-reload not available:', err);
  }
}

app.whenReady().then(async () => {
  console.log('[Sales Agent] App ready, initializing...');

  // Register IPC handlers
  registerSalesHandlers();

  // Initialize memory with default prospect and session 1
  try {
    await initializeSalesMemory('default-prospect', 1);
    console.log('[Sales Agent] Memory initialized');
  } catch (error) {
    console.error('[Sales Agent] Failed to initialize memory:', error);
  }

  // Create the window
  mainWindow = createSalesAgentWindow();

  console.log('[Sales Agent] Window created');

  // Handle window events
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  app.on('activate', () => {
    // On macOS, re-create window when dock icon is clicked
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createSalesAgentWindow();
    }
  });
});

// Cleanup on quit
app.on('before-quit', async () => {
  console.log('[Sales Agent] Shutting down...');
  try {
    await endSalesSession();
    console.log('[Sales Agent] Memory saved');
  } catch (error) {
    console.error('[Sales Agent] Failed to save memory:', error);
  }
});

app.on('window-all-closed', () => {
  // On macOS, apps typically stay active until Cmd+Q
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
