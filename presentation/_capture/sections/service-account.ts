import type { Browser, Page } from "playwright";
import { URLS, newContext, saveState, shot } from "../lib.ts";

const DIR = "service-account";

/**
 * Calls an Express endpoint in the browser and shows the response pretty-printed, with the
 * request line on top (headless Chrome's JSON viewer has no working pretty-print toggle).
 */
async function json(page: Page, path: string, name: string) {
  await page.setViewportSize({ width: 1280, height: 120 }); // fullPage then hugs the content
  const res = await page.goto(`${URLS.express}${path}`);
  const body = (await res?.text()) ?? "";
  let pretty = body;
  try { pretty = JSON.stringify(JSON.parse(body), null, 2); } catch { /* not JSON */ }
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  await page.setContent(`<!doctype html><body style="margin:0;font:13px Menlo,monospace">
    <div style="background:#f1f3f4;border-bottom:1px solid #dadce0;padding:8px 12px">
      <b>GET</b> ${esc(decodeURIComponent(`${URLS.express}${path}`))}
      <span style="float:right;color:${res?.ok() ? "#188038" : "#d93025"}">HTTP ${res?.status()}</span></div>
    <pre style="margin:0;padding:12px;white-space:pre-wrap">${esc(pretty)}</pre></body>`);
  await shot(page, DIR, name, { fullPage: true });
  return { status: res?.status(), body };
}

export async function serviceAccount(browser: Browser) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();

  // No browser login anywhere: the Express service authenticates itself with client_credentials.
  const p1 = await json(page, "/protected", "01-protected-token");
  const p2 = await json(page, "/protected/users?sort=-createdTimestamp&briefRepresentation=true", "04-users-newest-first");
  const p3 = await json(page, "/protected/users?sort=lastName,firstName&q=institution:%22Institution%20B%22&briefRepresentation=true", "05-users-filtered-sorted");
  const p4 = await json(page, "/protected/users/count", "06-users-count");
  const p5 = await json(page, "/protected/users?sort=bogus", "07-users-bad-sort");
  saveState("service-account.json", {
    protected: JSON.parse(p1.body ?? "{}"),
    statuses: [p1.status, p2.status, p3.status, p4.status, p5.status],
    badSort: p5.body,
    count: p4.body,
  });
  await ctx.close();
}
