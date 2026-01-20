import { ipcMain, app, BrowserWindow } from 'electron';
import * as fs from 'fs/promises';
import * as fsSync from 'fs';
import * as path from 'path';
import { FactStore } from '../core/facts';
import { getInspectRoot, getInspectTargetName } from '../config/inspector-config';

// Layer definitions
interface LayerInfo {
  id: string;
  name: string;
  path: string;
  type?: 'facts' | 'json';
}

// Cache for FactStore instances (read-only)
const storeCache: Map<string, FactStore> = new Map();

// File watchers
const watchers: fsSync.FSWatcher[] = [];
let refreshDebounceTimer: NodeJS.Timeout | null = null;
let inspectorWindowRef: BrowserWindow | null = null;

function getUserDataPath(): string {
  return app.getPath('userData');
}

// Get the root path based on inspection target
function getInspectRootPath(): string {
  return getInspectRoot();
}

/**
 * Clear the store cache so fresh data is loaded on next request.
 */
function clearStoreCache(): void {
  storeCache.clear();
  console.log('[Inspector] Store cache cleared');
}

/**
 * Notify the renderer to refresh its data.
 */
function notifyRefresh(): void {
  if (inspectorWindowRef && !inspectorWindowRef.isDestroyed()) {
    inspectorWindowRef.webContents.send('inspector:dataChanged');
    console.log('[Inspector] Sent refresh notification to renderer');
  }
}

/**
 * Debounced refresh handler - clears cache and notifies renderer.
 */
function handleFileChange(eventType: string, filename: string | null): void {
  console.log(`[Inspector] File change detected: ${eventType} ${filename || 'unknown'}`);

  // Debounce rapid changes (e.g., multiple files written at once)
  if (refreshDebounceTimer) {
    clearTimeout(refreshDebounceTimer);
  }

  refreshDebounceTimer = setTimeout(() => {
    clearStoreCache();
    notifyRefresh();
    refreshDebounceTimer = null;
  }, 500); // 500ms debounce
}

/**
 * Set up file watchers on data directories.
 */
export function setupFileWatchers(window: BrowserWindow): void {
  inspectorWindowRef = window;
  const inspectRoot = getInspectRootPath();

  // Directories to watch for Sales Agent
  const watchPaths = [
    path.join(inspectRoot, 'prospects'),
    path.join(inspectRoot, 'transcripts')
  ];

  for (const watchPath of watchPaths) {
    try {
      // Create directory if it doesn't exist
      if (!fsSync.existsSync(watchPath)) {
        fsSync.mkdirSync(watchPath, { recursive: true });
      }

      const watcher = fsSync.watch(watchPath, { recursive: true }, handleFileChange);
      watchers.push(watcher);
      console.log(`[Inspector] Watching: ${watchPath}`);
    } catch (error) {
      console.error(`[Inspector] Failed to watch ${watchPath}:`, error);
    }
  }

  console.log(`[Inspector] Configured for: ${getInspectTargetName()}`);
}

/**
 * Clean up file watchers.
 */
export function cleanupFileWatchers(): void {
  for (const watcher of watchers) {
    watcher.close();
  }
  watchers.length = 0;
  console.log('[Inspector] File watchers cleaned up');
}

async function getStore(storePath: string, name: string): Promise<FactStore | null> {
  const cacheKey = storePath;
  if (storeCache.has(cacheKey)) {
    return storeCache.get(cacheKey)!;
  }

  console.log(`[Inspector] Loading store from: ${storePath}`);

  // Try to load the store - it will handle missing index gracefully
  try {
    const store = new FactStore({
      name,
      storageDir: storePath
    });
    await store.load();
    const factCount = store.getAllFacts(true).length;
    console.log(`[Inspector] Loaded ${factCount} facts from ${name}`);
    storeCache.set(cacheKey, store);
    return store;
  } catch (error) {
    console.error(`[Inspector] Failed to load store ${name}:`, error);
    return null;
  }
}

/**
 * Get fact count for a layer (used for filtering empty layers).
 */
async function getLayerFactCount(layer: LayerInfo): Promise<number> {
  const inspectRoot = getInspectRootPath();
  if (layer.type === 'json') {
    // L4 transcript - read JSON file
    const transcriptPath = path.join(inspectRoot, layer.path);
    try {
      const data = await fs.readFile(transcriptPath, 'utf-8');
      const parsed = JSON.parse(data);
      return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
      return 0;
    }
  } else {
    // Facts-based layer
    const storePath = path.join(inspectRoot, layer.path);
    const store = await getStore(storePath, layer.id);
    if (!store) return 0;
    return store.getAllFacts(true).length;
  }
}

export function setupInspectorHandlers(): void {
  // Get all layers (including discovered sessions)
  ipcMain.handle('inspector:getLayers', async () => {
    const layers: LayerInfo[] = [];
    const inspectRoot = getInspectRootPath();

    // Sales Agent layer discovery
    const prospectsDir = path.join(inspectRoot, 'prospects');
    try {
      const prospects = await fs.readdir(prospectsDir);
      for (const prospectId of prospects) {
        const prospectPath = path.join(prospectsDir, prospectId);
        const stat = await fs.stat(prospectPath);
        if (!stat.isDirectory()) continue;

        // Add L3 prospect model layer
        const l3Path = path.join(prospectPath, 'L3_prospect_model');
        try {
          await fs.access(l3Path);
          layers.push({
            id: `L3_${prospectId}`,
            name: `L3 Prospect (${prospectId})`,
            path: `prospects/${prospectId}/L3_prospect_model`,
            type: 'facts'
          });
        } catch { /* doesn't exist */ }

        // Discover sessions (1, 2, 3)
        const sessionsDir = path.join(prospectPath, 'sessions');
        try {
          const sessions = await fs.readdir(sessionsDir);
          for (const sessionDir of sessions) {
            const match = sessionDir.match(/^session-([123])$/);
            if (!match) continue;
            const sessionNum = match[1];
            const sessionPath = path.join(sessionsDir, sessionDir);

            // Add L2 session prospect layer
            const l2Path = path.join(sessionPath, 'L2_session_prospect');
            try {
              await fs.access(l2Path);
              layers.push({
                id: `L2_${prospectId}_session-${sessionNum}`,
                name: `L2 Session ${sessionNum} (${prospectId})`,
                path: `prospects/${prospectId}/sessions/session-${sessionNum}/L2_session_prospect`,
                type: 'facts'
              });
            } catch { /* doesn't exist */ }

            // Add L0 session history layer
            const l0Path = path.join(sessionPath, 'L0_session_history');
            try {
              await fs.access(l0Path);
              layers.push({
                id: `L0_${prospectId}_session-${sessionNum}`,
                name: `L0 History ${sessionNum} (${prospectId})`,
                path: `prospects/${prospectId}/sessions/session-${sessionNum}/L0_session_history`,
                type: 'facts'
              });
            } catch { /* doesn't exist */ }
          }
        } catch { /* sessions dir may not exist */ }
      }
    } catch { /* prospects dir may not exist */ }

    // Discover Sales Agent transcripts (L4)
    const transcriptsDir = path.join(inspectRoot, 'transcripts');
    try {
      const prospects = await fs.readdir(transcriptsDir);
      for (const prospectId of prospects) {
        const prospectTranscriptDir = path.join(transcriptsDir, prospectId);
        const stat = await fs.stat(prospectTranscriptDir);
        if (!stat.isDirectory()) continue;

        const files = await fs.readdir(prospectTranscriptDir);
        for (const file of files) {
          const match = file.match(/^session-([123])\.json$/);
          if (!match) continue;
          const sessionNum = match[1];
          layers.push({
            id: `L4_${prospectId}_session-${sessionNum}`,
            name: `L4 Transcript ${sessionNum} (${prospectId})`,
            path: `transcripts/${prospectId}/session-${sessionNum}.json`,
            type: 'json'
          });
        }
      }
    } catch { /* transcripts dir may not exist */ }

    // Filter out layers with zero facts
    const layersWithFacts: LayerInfo[] = [];
    for (const layer of layers) {
      const count = await getLayerFactCount(layer);
      if (count > 0) {
        layersWithFacts.push(layer);
      }
    }

    // Group layers by their UI group prefix, sort each group, then flatten
    const grouped: Record<string, LayerInfo[]> = {};
    for (const layer of layersWithFacts) {
      // Determine group: L0, L2, L3, L4
      const groupKey = layer.id.substring(0, 2);
      if (!grouped[groupKey]) grouped[groupKey] = [];
      grouped[groupKey].push(layer);
    }

    // Sort each group by prospect ID and session number
    for (const group of Object.values(grouped)) {
      group.sort((a, b) => a.id.localeCompare(b.id));
    }

    // Flatten back in order: L0, L2, L3, L4
    const sortedLayers: LayerInfo[] = [
      ...(grouped['L0'] || []),
      ...(grouped['L2'] || []),
      ...(grouped['L3'] || []),
      ...(grouped['L4'] || [])
    ];

    return sortedLayers;
  });

  // Get facts for a layer
  ipcMain.handle('inspector:getLayerFacts', async (_event, layerId: string, includeDeleted: boolean = false) => {
    // Parse layer ID to get path
    let storePath: string;
    let storeName: string;
    const inspectRoot = getInspectRootPath();

    // Sales Agent layer ID parsing
    // L3_{prospectId}, L2_{prospectId}_session-{n}, L0_{prospectId}_session-{n}, L4_{prospectId}_session-{n}
    if (layerId.startsWith('L3_')) {
      const prospectId = layerId.replace('L3_', '');
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'L3_prospect_model');
      storeName = `L3_prospect_${prospectId}`;
    } else if (layerId.startsWith('L2_')) {
      // L2_{prospectId}_session-{n}
      const match = layerId.match(/^L2_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L2_session_prospect');
      storeName = `L2_session_prospect_${prospectId}_${sessionNum}`;
    } else if (layerId.startsWith('L0_')) {
      // L0_{prospectId}_session-{n}
      const match = layerId.match(/^L0_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L0_session_history');
      storeName = `L0_session_${prospectId}_${sessionNum}`;
    } else if (layerId.startsWith('L4_')) {
      // L4_{prospectId}_session-{n}
      const match = layerId.match(/^L4_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      const transcriptPath = path.join(inspectRoot, 'transcripts', prospectId, `session-${sessionNum}.json`);
      try {
        const data = await fs.readFile(transcriptPath, 'utf-8');
        return JSON.parse(data);
      } catch {
        return [];
      }
    } else {
      return [];
    }

    const store = await getStore(storePath, storeName);
    if (!store) return [];
    return store.getAllFacts(includeDeleted);
  });

  // Get facts at a point in time
  ipcMain.handle('inspector:getLayerFactsAtTime', async (_event, layerId: string, timestamp: number) => {
    // Parse layer ID to get path
    let storePath: string;
    let storeName: string;
    const inspectRoot = getInspectRootPath();

    // Sales Agent layer ID parsing
    if (layerId.startsWith('L3_')) {
      const prospectId = layerId.replace('L3_', '');
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'L3_prospect_model');
      storeName = `L3_prospect_${prospectId}`;
    } else if (layerId.startsWith('L2_')) {
      const match = layerId.match(/^L2_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L2_session_prospect');
      storeName = `L2_session_prospect_${prospectId}_${sessionNum}`;
    } else if (layerId.startsWith('L0_')) {
      const match = layerId.match(/^L0_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L0_session_history');
      storeName = `L0_session_${prospectId}_${sessionNum}`;
    } else {
      return [];
    }

    const store = await getStore(storePath, storeName);
    if (!store) return [];
    return store.getFactsAtTime(timestamp);
  });

  // Get timeline events
  ipcMain.handle('inspector:getTimelineEvents', async (_event, layerId: string) => {
    // Parse layer ID to get path
    let storePath: string;
    let storeName: string;
    const inspectRoot = getInspectRootPath();

    // Sales Agent layer ID parsing
    if (layerId.startsWith('L3_')) {
      const prospectId = layerId.replace('L3_', '');
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'L3_prospect_model');
      storeName = `L3_prospect_${prospectId}`;
    } else if (layerId.startsWith('L2_')) {
      const match = layerId.match(/^L2_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L2_session_prospect');
      storeName = `L2_session_prospect_${prospectId}_${sessionNum}`;
    } else if (layerId.startsWith('L0_')) {
      const match = layerId.match(/^L0_(.+)_session-(\d)$/);
      if (!match) return [];
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L0_session_history');
      storeName = `L0_session_${prospectId}_${sessionNum}`;
    } else {
      return [];
    }

    const store = await getStore(storePath, storeName);
    if (!store) return [];
    return store.getTimelineEvents();
  });

  // Get transcript for a session
  ipcMain.handle('inspector:getTranscript', async (_event, sessionId: string) => {
    const transcriptPath = path.join(getUserDataPath(), 'transcripts', `${sessionId}.json`);
    try {
      const data = await fs.readFile(transcriptPath, 'utf-8');
      return JSON.parse(data);
    } catch {
      return [];
    }
  });

  // List all sessions
  ipcMain.handle('inspector:listSessions', async () => {
    const transcriptsDir = path.join(getUserDataPath(), 'transcripts');
    try {
      const files = await fs.readdir(transcriptsDir);
      return files.filter(f => f.endsWith('.json')).map(f => f.replace('.json', ''));
    } catch {
      return [];
    }
  });

  // Get layer stats
  ipcMain.handle('inspector:getLayerStats', async (_event, layerId: string) => {
    // Parse layer ID to get path
    let storePath: string;
    let storeName: string;
    const inspectRoot = getInspectRootPath();

    // Sales Agent layer ID parsing
    if (layerId.startsWith('L3_')) {
      const prospectId = layerId.replace('L3_', '');
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'L3_prospect_model');
      storeName = `L3_prospect_${prospectId}`;
    } else if (layerId.startsWith('L2_')) {
      const match = layerId.match(/^L2_(.+)_session-(\d)$/);
      if (!match) return null;
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L2_session_prospect');
      storeName = `L2_session_prospect_${prospectId}_${sessionNum}`;
    } else if (layerId.startsWith('L0_')) {
      const match = layerId.match(/^L0_(.+)_session-(\d)$/);
      if (!match) return null;
      const [, prospectId, sessionNum] = match;
      storePath = path.join(inspectRoot, 'prospects', prospectId, 'sessions', `session-${sessionNum}`, 'L0_session_history');
      storeName = `L0_session_${prospectId}_${sessionNum}`;
    } else {
      return null;
    }

    const store = await getStore(storePath, storeName);
    if (!store) return null;
    return store.getStats();
  });

  // Clear all memory data
  ipcMain.handle('inspector:clearAll', async () => {
    try {
      const inspectRoot = getInspectRootPath();

      // Clear the store cache first
      storeCache.clear();

      // Delete Sales Agent prospects directory (L0, L2, L3)
      const prospectsDir = path.join(inspectRoot, 'prospects');
      try {
        await fs.rm(prospectsDir, { recursive: true, force: true });
        console.log('[Inspector] Deleted prospects directory');
      } catch (error) {
        console.error('[Inspector] Failed to delete prospects:', error);
      }

      // Delete Sales Agent transcripts (L4)
      const transcriptsDir = path.join(inspectRoot, 'transcripts');
      try {
        await fs.rm(transcriptsDir, { recursive: true, force: true });
        console.log('[Inspector] Deleted transcripts directory');
      } catch (error) {
        console.error('[Inspector] Failed to delete transcripts:', error);
      }

      console.log(`[Inspector] All ${getInspectTargetName()} memory cleared`);
      return { success: true };
    } catch (error) {
      console.error('[Inspector] Clear all failed:', error);
      return { success: false, error: (error as Error).message };
    }
  });
}
