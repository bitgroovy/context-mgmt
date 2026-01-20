import { BrowserWindow, Menu } from 'electron';
import * as path from 'path';

// iPhone 16 Pro Max dimensions (CSS points)
const WINDOW_WIDTH = 440;
const WINDOW_HEIGHT = 956;

let salesAgentWindow: BrowserWindow | null = null;

export function getSalesAgentWindow(): BrowserWindow | null {
  return salesAgentWindow;
}

export function createSalesAgentWindow(): BrowserWindow {
  salesAgentWindow = new BrowserWindow({
    width: WINDOW_WIDTH,
    height: WINDOW_HEIGHT,
    resizable: true,
    show: false, // Don't show until ready to prevent blank screen
    webPreferences: {
      preload: path.join(__dirname, '..', 'sales-agent-preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  // Show window only after content is ready
  salesAgentWindow.once('ready-to-show', () => {
    salesAgentWindow?.show();
  });

  // Load the sales-agent.html file
  salesAgentWindow.loadFile(path.join(__dirname, '..', '..', '..', 'src', 'sales-agent.html'));

  // Enable right-click context menu with Inspect Element
  salesAgentWindow.webContents.on('context-menu', (_event, params) => {
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Inspect Element',
        click: () => {
          salesAgentWindow?.webContents.inspectElement(params.x, params.y);
        }
      }
    ]);
    contextMenu.popup();
  });

  salesAgentWindow.on('closed', () => {
    salesAgentWindow = null;
  });

  return salesAgentWindow;
}
