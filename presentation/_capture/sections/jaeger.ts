import type { Browser, Page } from "playwright";
import { URLS, newContext, saveState, shot } from "../lib.ts";

const DIR = "otel";

interface Trace {
  traceID: string;
  spans: {
    operationName: string;
    startTime: number;
    references?: { refType: string }[];
    tags?: { key: string; value: unknown }[];
  }[];
  processes: Record<string, { serviceName: string }>;
}

async function traces(service: string, operation?: string): Promise<Trace[]> {
  const q = new URLSearchParams({ service, lookback: "6h", limit: "300" });
  if (operation) q.set("operation", operation);
  const res = await fetch(`${URLS.jaeger}/api/traces?${q}`);
  return ((await res.json()) as { data: Trace[] }).data;
}

const services = (t: Trace) => new Set(Object.values(t.processes).map((p) => p.serviceName));
const rootOp = (t: Trace) => t.spans.reduce((a, b) => (a.startTime < b.startTime ? a : b)).operationName;

/** Biggest trace matching a predicate (most services, then most spans). */
async function pick(service: string, pred: (t: Trace) => boolean, operation?: string) {
  const list = (await traces(service, operation)).filter(pred);
  list.sort((a, b) => services(b).size - services(a).size || b.spans.length - a.spans.length);
  return list[0];
}

async function openTrace(page: Page, t: Trace | undefined, name: string) {
  if (!t) return console.warn(`  ⚠ no trace for ${name}`);
  await page.goto(`${URLS.jaeger}/trace/${t.traceID}`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await shot(page, DIR, name);
  return { id: t.traceID, root: rootOp(t), services: [...services(t)], spans: t.spans.length };
}

export async function jaeger(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });

  // Search page with the service list
  await page.goto(`${URLS.jaeger}/search?service=ssr&lookback=1h&limit=20`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await shot(page, DIR, "01-search-ssr");

  const found: Record<string, unknown> = {};
  found.ssrExpress = await openTrace(page,
    await pick("ssr", (t) => services(t).has("express") && services(t).has("keycloak")), "02-trace-ssr-express-keycloak");
  found.pwa = await openTrace(page,
    await pick("pwa", (t) => rootOp(t).includes("POST")), "03-trace-pwa-token");
  found.keycloakToken = await openTrace(page,
    await pick("keycloak", (t) => rootOp(t).includes("/token")), "04-trace-keycloak-token");
  // GET /protected = introspection only (the grant span would mean the old self-introspection demo).
  const failed = (t: Trace) => t.spans.some((s) => s.tags?.some((g) => g.key === "error" && g.value === true));
  const grant = (t: Trace) => t.spans.some((s) => s.operationName === "POST /realms/{realm}/protocol/{protocol}/token");
  found.expressIntrospection = await openTrace(page,
    await pick("express", (t) => rootOp(t) === "GET /protected" && !grant(t) && !failed(t)), "05-trace-express-protected");
  // GET /protected/jwks: the first call fetches the JWKS (Keycloak span), later ones stay in Express.
  found.expressJwksCold = await openTrace(page,
    await pick("express", (t) => rootOp(t) === "GET /protected/jwks" && services(t).has("keycloak")), "08-trace-express-jwks-cold");
  found.expressJwksWarm = await openTrace(page,
    await pick("express", (t) => rootOp(t) === "GET /protected/jwks" && !services(t).has("keycloak")), "09-trace-express-jwks-warm");
  found.mobileAction = await openTrace(page,
    await pick("mobile", (t) => rootOp(t) === "auth.action"), "06-trace-mobile-auth-action");

  // Mobile span list (login / refresh / action / logout)
  await page.goto(`${URLS.jaeger}/search?service=mobile&lookback=6h&limit=20`);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(1500);
  await shot(page, DIR, "07-search-mobile");

  saveState("jaeger.json", found);
  await ctx.close();
}
