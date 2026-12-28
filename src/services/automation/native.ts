import { createRequire } from 'node:module';
const require = createRequire(__filename);

/** Prebuilt mouse, keyboard, window and capture bindings for the current system. */
export const libnut: any = require(`@nut-tree-fork/libnut-${process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux'}`);
libnut.setMouseDelay(0);
libnut.setKeyboardDelay(0);
