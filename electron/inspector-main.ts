import * as path from 'path';
import { config } from 'dotenv';

// Load environment variables (from project root)
config({ path: path.join(__dirname, '..', '..', '.env') });

import { app, BrowserWindow } from 'electron';
import { setupInspectorHandlers, setupFileWatchers, cleanupFileWatchers } from './ipc/inspector-handlers';
import { getInspectTargetName } from './config/inspector-config';

// Set app name for userData path
app.setName('context-mgmt');

let inspectorWindow: BrowserWindow | null = null;

function createInspectorWindow(): BrowserWindow {
  const targetName = getInspectTargetName();
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    title: `Context Inspector - ${targetName}`,
    webPreferences: {
      preload: path.join(__dirname, 'inspector-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // __dirname is dist/electron, so go up twice to reach project root
  win.loadFile(path.join(__dirname, '..', '..', 'src', 'inspector.html'));
  return win;
}

app.whenReady().then(() => {
  setupInspectorHandlers();
  inspectorWindow = createInspectorWindow();

  // Set up file watchers for auto-refresh
  setupFileWatchers(inspectorWindow);

  inspectorWindow.on('closed', () => {
    cleanupFileWatchers();
    inspectorWindow = null;
  });
});

app.on('window-all-closed', () => {
  cleanupFileWatchers();
  app.quit();
});
