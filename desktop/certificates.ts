import { existsSync } from "node:fs";

// The packaged service's OpenSSL can look under the build distro's /usr/lib/ssl.
// Select the host trust store before aiohttp creates its default TLS context.
export function serviceTrustStore(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (path: string) => boolean = existsSync,
): NodeJS.ProcessEnv {
  if (
    !["linux", "darwin"].includes(platform) ||
    env.SSL_CERT_FILE !== undefined ||
    env.SSL_CERT_DIR !== undefined
  )
    return {};

  const bundle = [
    "/etc/ssl/certs/ca-certificates.crt",
    "/etc/pki/tls/certs/ca-bundle.crt",
    "/etc/ssl/ca-bundle.pem",
    "/etc/ssl/cert.pem", // Also on a Mac
  ].find(exists);
  return bundle ? { SSL_CERT_FILE: bundle } : {};
}
