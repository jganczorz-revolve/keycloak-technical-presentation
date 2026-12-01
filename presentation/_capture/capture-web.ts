/**
 * Captures every browser screenshot used by presentation/**.md against the running demo stack.
 *
 *   npx tsx capture-web.ts              # all sections, in order
 *   npx tsx capture-web.ts pwa ssr      # selected sections
 *
 * Needs: `docker compose up` (fresh realm), Google Chrome installed, and for the "theme"
 * section the Keycloakify dev server on :5173 (`npm --prefix keycloak-theme run dev`).
 */
import type { Browser } from "playwright";
import { launch } from "./lib.ts";

type Section = (b: Browser) => Promise<void>;
const load = (file: string, fn: string) => async (b: Browser) =>
  ((await import(`./sections/${file}.ts`)) as Record<string, Section>)[fn](b);

const SECTIONS: Record<string, Section> = {
  pwa: load("pwa", "pwa"),
  ssr: load("ssr", "ssr"),
  "service-account": load("service-account", "serviceAccount"),
  admin: load("admin", "admin"),
  flows: load("flows", "flows"), // registers flows@demo.com; enrolls OTP / WebAuthn / passkey / recovery codes
  theme: load("theme", "theme"), // after flows: emails and the OTP page exist by then
  authz: load("authz", "authz"), // realm authz: admin console Authorization tab + the SPA per user
  uma: load("uma", "uma"), // realm uma: request/approve/revoke between Alice and Bob, Carol registers
  jaeger: load("jaeger", "jaeger"), // last: traces from everything above
};

const wanted = process.argv.slice(2);
const order = wanted.length ? wanted : Object.keys(SECTIONS);

const browser = await launch();
try {
  for (const name of order) {
    const fn = SECTIONS[name];
    if (!fn) throw new Error(`Unknown section "${name}". Known: ${Object.keys(SECTIONS).join(", ")}`);
    console.log(`▶ ${name}`);
    await fn(browser);
  }
} finally {
  await browser.close();
}
