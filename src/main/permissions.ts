import { session, shell, systemPreferences, type WebContents } from 'electron';

const mac = process.platform === 'darwin', win = process.platform === 'win32';
export type PermissionId = 'screen' | 'accessibility' | 'microphone';
export interface PermissionState { id: PermissionId; label: string; ok: boolean; note: string }

export function permissionStates(): PermissionState[] {
  const media = (k: 'screen' | 'microphone') => mac || (win && k === 'microphone') ? systemPreferences.getMediaAccessStatus(k) === 'granted' : true;
  const auto = mac ? '' : 'No permission is needed on this system.';
  return [
    { id: 'screen', label: 'See the screen', ok: media('screen'), note: auto },
    { id: 'accessibility', label: 'Use the mouse and keyboard', ok: mac ? systemPreferences.isTrustedAccessibilityClient(false) : true, note: win ? 'Windows running as administrator stay out of reach.' : auto },
    { id: 'microphone', label: 'Hear you', ok: media('microphone'), note: win ? 'Needs "Let desktop apps access your microphone".' : '' },
  ];
}
export async function requestPermission(id: PermissionId) {
  if (mac) {
    if (id === 'microphone' && await systemPreferences.askForMediaAccess('microphone')) return;
    if (id === 'accessibility') systemPreferences.isTrustedAccessibilityClient(true);
    await shell.openExternal(`x-apple.systempreferences:com.apple.preference.security?Privacy_${{ screen: 'ScreenCapture', accessibility: 'Accessibility', microphone: 'Microphone' }[id]}`);
  } else if (win && id === 'microphone') await shell.openExternal('ms-settings:privacy-microphone');
}
/** Web permissions: the microphone, for our own windows only. */
export function restrictWebPermissions(own: (wc: WebContents | null) => boolean) {
  const ok = (wc: WebContents | null, p: string, types?: string[]) => own(wc) && p === 'media' && !types?.includes('video');
  session.defaultSession.setPermissionRequestHandler((wc, p, cb, d: any) => cb(ok(wc, p, d?.mediaTypes)));
  session.defaultSession.setPermissionCheckHandler((wc, p, _o, d: any) => ok(wc, p, d?.mediaType ? [d.mediaType] : undefined));
}
