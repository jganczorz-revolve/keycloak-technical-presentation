import { chromium } from "playwright";
const b = await chromium.launch({ channel: "chrome" });
const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } }); const p = await ctx.newPage();
await p.goto("http://localhost:8080/realms/demo/account/");
await p.fill("#username","user@demo.com"); await p.click("#kc-login"); await p.fill("#password","password"); await p.click("#kc-login");
await p.waitForLoadState("networkidle"); await p.waitForTimeout(1500);
console.log(await p.locator(".pf-v5-c-nav__link, .pf-v5-c-nav__section-title, .pf-v5-c-nav__item button").evaluateAll(es => es.map(e => { const cs = getComputedStyle(e); return `${e.tagName} "${e.textContent?.trim()}" color=${cs.color} bg=${cs.backgroundColor} vis=${cs.visibility} op=${cs.opacity}`; })));
await b.close();
