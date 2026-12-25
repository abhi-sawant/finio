/** That "I use Finio on another device" was chosen, so signing in comes back to it. */
const KEY = 'finio-get-data';

export function rememberDeviceStep(name: string): void {
  try {
    sessionStorage.setItem(KEY, name);
  } catch {
    /* signing in then lands on the restore step */
  }
}

/** The name typed before, or null when the step wasn't chosen. */
export function rememberedDeviceStep(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function forgetDeviceStep(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}
