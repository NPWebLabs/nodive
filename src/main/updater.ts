import { existsSync } from 'node:fs';
import path from 'node:path';
import { app } from 'electron';

/** Updates need a release feed (see README). Builds made without one skip this. */
export async function checkForUpdates(say: (m: string) => void) {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE || !existsSync(path.join(process.resourcesPath, 'app-update.yml'))) return 'This build does not update itself.';
  const { autoUpdater } = (await import('electron-updater')).default;
  autoUpdater.on('update-downloaded', i => say(`Version ${i.version} is ready and will be installed when you quit.`));
  const r = await autoUpdater.checkForUpdates();
  return r?.isUpdateAvailable ? `Downloading version ${r.updateInfo.version}.` : 'You have the latest version.';
}
