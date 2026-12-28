import path from 'node:path';
import { app } from 'electron';

const unpacked = (p: string) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');
export const root = () => app.getAppPath();
export const ocrDataDir = () => unpacked(path.join(root(), 'node_modules/@tesseract.js-data/eng/4.0.0_best_int'));
export const modelsDir = () => app.isPackaged ? path.join(process.resourcesPath, 'models') : path.join(root(), 'models');
export const assetFile = (f: string) => unpacked(path.join(root(), 'assets', f));
export const distFile = (f: string) => path.join(root(), 'dist', f);
