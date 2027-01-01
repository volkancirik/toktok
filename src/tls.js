// The own certificate of TokTok, and one port for the page and for the phone apps.
// A browser comes with plain HTTP. An app comes with TLS and accepts only this certificate: the link in the QR code carries its fingerprint.
// The key stays in the home folder of TokTok and never leaves this computer.
import { createHash, createPrivateKey, generateKeyPairSync, randomBytes, sign, X509Certificate } from 'node:crypto';
import net from 'node:net';

const len = (n) => (n < 128 ? [n] : n < 256 ? [0x81, n] : [0x82, n >> 8, n & 255]);
const tlv = (tag, ...parts) => { const b = Buffer.concat(parts.map((p) => Buffer.from(p))); return Buffer.concat([Buffer.from([tag, ...len(b.length)]), b]); };
const seq = (...parts) => tlv(0x30, ...parts);
const oid = (text) => { const [a, b, ...rest] = text.split('.').map(Number), out = [40 * a + b]; for (let v of rest) { const x = [v & 127]; while ((v >>= 7)) x.unshift((v & 127) | 128); out.push(...x); } return tlv(6, out); };
// Until 2049 a certificate must give the time in the short form.
const time = (d) => { const s = d.toISOString().replace(/[-:T]|\.\d+/g, ''); return d.getUTCFullYear() < 2050 ? tlv(0x17, Buffer.from(s.slice(2))) : tlv(0x18, Buffer.from(s)); };
const YEARS = 20;

export const fingerprint = (pem) => new X509Certificate(pem).fingerprint256.replace(/:/g, '').toLowerCase();

// A certificate that signs itself, with a P-256 key. Nobody else trusts it: the apps know it by its fingerprint.
export function makeCert(now = new Date()) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const alg = seq(oid('1.2.840.10045.4.3.2')), name = seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from('TokTok')))));
  const serial = randomBytes(16); serial[0] = (serial[0] & 0x7f) | 0x40;
  const ext = (id, critical, value) => seq(oid(id), ...(critical ? [tlv(1, [0xff])] : []), tlv(4, value));
  const tbs = seq(tlv(0xa0, tlv(2, [2])), tlv(2, serial), alg, name, seq(time(now), time(new Date(Date.UTC(now.getUTCFullYear() + YEARS, now.getUTCMonth(), now.getUTCDate())))), name,
    publicKey.export({ type: 'spki', format: 'der' }),
    // Not a CA, a key for signatures, and only for servers.
    tlv(0xa3, seq(ext('2.5.29.19', true, seq()), ext('2.5.29.15', true, tlv(3, [7, 0x80])), ext('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))))));
  const der = seq(tbs, alg, tlv(3, [0], sign('sha256', tbs, { key: privateKey, dsaEncoding: 'der' })));
  const cert = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
  return { cert, key: privateKey.export({ type: 'pkcs8', format: 'pem' }), sha256: createHash('sha256').update(der).digest('hex') };
}

// The certificate in the home folder, or a new one when there is none, when it does not go with its key, or when it ends within a year.
// A new one means that each phone app must scan the code again.
export function ownCert({ load, save, now = new Date() }) {
  try {
    const { cert, key } = load(), x = new X509Certificate(cert);
    if (x.checkPrivateKey(createPrivateKey(key)) && new Date(x.validTo) - now > 365 * 864e5) return { cert, key, sha256: fingerprint(cert) };
  } catch { /* no certificate yet, or a broken one */ }
  const c = makeCert(now); save({ cert: c.cert, key: c.key }); return c;
}

// One port for both: the first byte of a TLS connection is 22, and HTTP starts with a letter.
// A connection that says nothing for 10 s goes away. allowed(ip) stops a stranger before the TLS handshake.
export function both(plain, secure, allowed = () => true, quiet = 10000) {
  const all = new Set();
  // No delay for small writes, as http.createServer does for its own connections.
  const server = net.createServer({ noDelay: true }, (sock) => {
    if (!allowed(sock.remoteAddress)) return sock.destroy();
    const drop = () => sock.destroy();
    all.add(sock); sock.on('error', drop).setTimeout(quiet).on('timeout', drop).once('close', () => all.delete(sock));
    sock.once('data', (b) => {
      sock.setTimeout(0); sock.off('error', drop).off('timeout', drop); sock.pause(); sock.unshift(b);
      (b[0] === 22 ? secure : plain).emit('connection', sock); process.nextTick(() => sock.resume());
    });
  });
  // The two servers get their connections from this one, and never listen themselves. Node starts the time limits of a server
  // (headersTimeout, requestTimeout) when it listens, so they hear it from this one, and they stop with it.
  server.on('listening', () => { plain.emit('listening'); secure.emit('listening'); }).on('close', () => { plain.close(); secure.close(); });
  // Each connection, also an open line of events or a line with TLS. 'close' comes later, so the set does not change in the loop.
  server.closeAllConnections = () => { for (const s of all) s.destroy(); };
  return server;
}
