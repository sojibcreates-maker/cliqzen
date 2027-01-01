import { safeStorage } from 'electron';
import { getSettings, setSettings } from './settings';

/** Store an API key / token encrypted with the OS keychain (DPAPI on Windows). */
export function setSecret(name: string, value: string) {
  const secrets = { ...getSettings().secrets };
  if (!value) delete secrets[name];
  else if (safeStorage.isEncryptionAvailable()) secrets[name] = 'enc:' + safeStorage.encryptString(value).toString('base64');
  else secrets[name] = 'b64:' + Buffer.from(value, 'utf8').toString('base64'); // fallback (Linux without keyring)
  setSettings({ secrets });
}

export function getSecret(name: string): string | null {
  const v = getSettings().secrets?.[name];
  if (!v) return null;
  try {
    if (v.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(v.slice(4), 'base64'));
    if (v.startsWith('b64:')) return Buffer.from(v.slice(4), 'base64').toString('utf8');
  } catch { return null; }
  return null;
}
