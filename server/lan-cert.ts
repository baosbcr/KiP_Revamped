// A self-signed certificate for the LAN, so phones can open the game over HTTPS. Some phone features only work on
// HTTPS pages: the tilt and motion sensors (DESIGN.md, the two sensor debuffs). Made with openssl (Git for Windows
// ships it) the first time, and made again when the PC's address changes. Phones warn that it isn't trusted once;
// tap "Advanced" → "Proceed" and it's fine from then on. Kept in .certs/, which isn't committed.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../.certs/', import.meta.url));
const OPENSSL = ['openssl', 'C:/Program Files/Git/mingw64/bin/openssl.exe', 'C:/Program Files/Git/usr/bin/openssl.exe'];

/** The key and certificate for `ip` (and localhost), or null when openssl can't be found. */
export function lanCert(ip: string): { key: Buffer; cert: Buffer } | null {
  const key = DIR + 'lan.key', cert = DIR + 'lan.crt', made = DIR + 'lan.ip';
  if (!(existsSync(cert) && existsSync(made) && readFileSync(made, 'utf8') === ip)) {
    mkdirSync(DIR, { recursive: true });
    const args = ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-sha256', '-days', '825', '-keyout', key, '-out', cert,
      '-subj', '/CN=KiP Revamped (LAN)', '-addext', `subjectAltName=IP:${ip},DNS:localhost,IP:127.0.0.1`];
    const ok = OPENSSL.some(bin => {
      try { execFileSync(bin, args, { stdio: 'ignore' }); return true; } catch { return false; }
    });
    if (!ok) return null;
    writeFileSync(made, ip);
  }
  return { key: readFileSync(key), cert: readFileSync(cert) };
}
