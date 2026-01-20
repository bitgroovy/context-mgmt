import { app } from 'electron';
import * as path from 'path';

// Get user data path lazily (after app ready)
let userDataPath: string | null = null;

function getUserDataPath(): string {
  if (!userDataPath) {
    userDataPath = app.getPath('userData');
  }
  return userDataPath;
}

export function getInspectRoot(): string {
  return path.join(getUserDataPath(), 'sales-agent');
}

export function getInspectTargetName(): string {
  return 'Sales Agent';
}
