import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('inspector', {
  // Get all available layers
  getLayers: () => ipcRenderer.invoke('inspector:getLayers'),

  // Get facts for a specific layer
  getLayerFacts: (layer: string, includeDeleted?: boolean) =>
    ipcRenderer.invoke('inspector:getLayerFacts', layer, includeDeleted),

  // Get facts at a specific point in time
  getLayerFactsAtTime: (layer: string, timestamp: number) =>
    ipcRenderer.invoke('inspector:getLayerFactsAtTime', layer, timestamp),

  // Get timeline events for a layer
  getTimelineEvents: (layer: string) =>
    ipcRenderer.invoke('inspector:getTimelineEvents', layer),

  // Get L4 transcript
  getTranscript: (sessionId: string) =>
    ipcRenderer.invoke('inspector:getTranscript', sessionId),

  // List all sessions
  listSessions: () => ipcRenderer.invoke('inspector:listSessions'),

  // Get layer stats
  getLayerStats: (layer: string) =>
    ipcRenderer.invoke('inspector:getLayerStats', layer),

  // Clear all memory data
  clearAll: () => ipcRenderer.invoke('inspector:clearAll'),

  // Listen for data changes (file watcher triggered)
  onDataChanged: (callback: () => void) => {
    ipcRenderer.on('inspector:dataChanged', () => callback());
  }
});
