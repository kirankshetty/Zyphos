// Opens every sidebar menu item as a super-admin and reports the ones that fail.
// Needs the dev server running (npm run dev) and, in .env (gitignored):
//   E2E_ADMIN_EMAIL=...      a super-admin in the DEV database
//   E2E_ADMIN_PASSWORD=...
// Run: npx playwright test tests/superadmin-menu.spec.ts
// Writes test-results/superadmin-menu.json.
import { test, expect, type Page } from "@playwright/test";
import fs from "fs";

const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;

type Finding = {
  menu: string; url: string;
  apiErrors: string[]; pageErrors: string[]; consoleErrors: string[]; screenText: string[];
};

const ERROR_TEXT = [/404 Page Not Found/i, /Something went wrong/i, /Failed to (load|fetch)/i, /Internal Server Error/i, /^Error\b/i];

async function sidebarLinks(page: Page) {
  return page.$$eval('[data-sidebar="sidebar"] a[href]', (as) =>
    as.map((a) => ({ menu: (a.textContent || "").trim(), url: a.getAttribute("href")! }))
      .filter((l) => l.url.startsWith("/")));
}

test("super-admin menu items open without errors", async ({ page }) => {
  test.setTimeout(15 * 60_000);
  test.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env");

  const login = await page.request.post("/api/auth/login", { data: { email, password } });
  expect(login.status(), "login").toBe(200);
  const me = await page.request.get("/api/auth/me");
  expect(JSON.stringify(await me.json())).not.toMatch(/"companyId":"/); // must be a super-admin

  await page.goto("/");
  await page.waitForSelector('[data-sidebar="sidebar"] a[href]', { timeout: 30_000 });
  const seen = new Set<string>();
  const links = (await sidebarLinks(page)).filter((l) => !seen.has(l.url) && seen.add(l.url));

  const findings: Finding[] = [];
  for (const link of links) {
    const f: Finding = { ...link, apiErrors: [], pageErrors: [], consoleErrors: [], screenText: [] };
    const onResp = (r: any) => {
      const u = new URL(r.url());
      if (u.pathname.startsWith("/api/") && r.status() >= 400) f.apiErrors.push(`${r.status()} ${r.request().method()} ${u.pathname}${u.search}`);
    };
    const onPageErr = (e: Error) => f.pageErrors.push(e.message.split("\n")[0]);
    const onConsole = (m: any) => { if (m.type() === "error") f.consoleErrors.push(m.text().slice(0, 300)); };
    page.on("response", onResp); page.on("pageerror", onPageErr); page.on("console", onConsole);

    await page.goto(link.url, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
    await page.waitForTimeout(1500);

    const texts = await page.locator("main, [role=alert], [data-state=open][role=status], li[role=status]").allInnerTexts().catch(() => []);
    for (const line of texts.join("\n").split("\n").map((s) => s.trim()).filter(Boolean)) {
      if (ERROR_TEXT.some((re) => re.test(line))) f.screenText.push(line.slice(0, 200));
    }
    if (!(await page.locator('[data-sidebar="sidebar"]').count())) f.screenText.push("(sidebar gone: page crashed or logged out)");

    page.off("response", onResp); page.off("pageerror", onPageErr); page.off("console", onConsole);
    f.screenText = [...new Set(f.screenText)];
    findings.push(f);
    const bad = f.apiErrors.length + f.pageErrors.length + f.screenText.length;
    console.log(`${bad ? "FAIL" : "ok  "} ${link.menu} (${link.url})${bad ? "\n   " + [...f.apiErrors, ...f.pageErrors, ...f.screenText].join("\n   ") : ""}`);
  }

  fs.mkdirSync("test-results", { recursive: true });
  fs.writeFileSync("test-results/superadmin-menu.json", JSON.stringify(findings, null, 2));
});
