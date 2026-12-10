// End-to-end check of App Studio: create an app, add a playbook rule, have Claude build
// a page, check the live preview, restore checkpoints, change a guardrail, publish.
//
// Makes real Claude calls (costs a little), so it only runs when asked:
//   RUN_AI_TESTS=1 npx playwright test tests/app-studio.spec.ts
// Needs the dev server and E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (super-admin) in .env.
// Leaves an app named "Studio test <timestamp>" behind; delete it from App Builder.
import { test, expect, type Page } from "@playwright/test";

const email = process.env.E2E_ADMIN_EMAIL;
const password = process.env.E2E_ADMIN_PASSWORD;

async function waitForClaude(page: Page) {
  await expect(page.getByTestId("input-studio-message")).toBeDisabled({ timeout: 15_000 });
  await expect(page.getByTestId("input-studio-message")).toBeEnabled({ timeout: 8 * 60_000 });
}

test("App Studio: chat builds a page, preview, restore, publish", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  test.skip(process.env.RUN_AI_TESTS !== "1", "Set RUN_AI_TESTS=1 to run (makes real Claude calls)");
  test.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env");

  const login = await page.request.post("/api/auth/login", { data: { email, password } });
  expect(login.status()).toBe(200);
  // Right after a server restart the session can take a moment to be readable; a 401 then
  // makes Zyphos reload the page and lose typed text.
  await expect.poll(async () => (await page.request.get("/api/auth/me")).status(), { timeout: 15_000 }).toBe(200);

  // 1. Create an app from the App Builder page
  const name = `Studio test ${Date.now()}`;
  await page.goto("/app-builder");
  await page.getByTestId("input-studio-app-name").fill(name);
  await page.getByTestId("button-create-studio-app").click();
  await expect(page).toHaveURL(/\/app-builder\/studio\//);
  const appId = page.url().split("/").pop()!;
  console.log("RESULT app id:", appId);
  await expect(page.getByTestId("text-studio-app-name")).toHaveText(name);
  await expect(page.getByTestId("checkpoint-1")).toBeVisible();

  // 2. A company playbook rule Claude must follow
  await page.getByTestId("tab-studio-playbook").click();
  await page.getByTestId("button-add-doc").click();
  const docTitle = `Visitor policy (test ${Date.now()})`;
  await page.getByTestId("input-doc-title").fill(docTitle);
  await page.getByTestId("input-doc-body").fill("Visitor badge numbers always start with V- followed by 4 digits. Every visitor must accept the NDA: add a required 'NDA accepted' checkbox to any visitor check-in form.");
  await page.getByTestId("button-save-doc").click();
  await expect(page.getByText(docTitle)).toBeVisible();

  // 3. Ask Claude to build
  await page.getByTestId("input-studio-message").fill(
    "Build a simple visitor log: one page where reception checks a visitor in (visitor name, their company, host employee, badge number) and below it a table of today's visitors.",
  );
  await page.getByTestId("button-studio-send").click();
  await waitForClaude(page);
  await expect(page.getByTestId("studio-chat")).toContainText("Saved as checkpoint 2", { timeout: 15_000 });
  const reply = await page.getByTestId("studio-chat").innerText();
  console.log("RESULT chat:\n" + reply.slice(-1200));
  await page.getByTestId("tab-studio-checkpoints").click();
  await expect(page.getByTestId("checkpoint-2")).toBeVisible();

  // 4. The live preview shows the new page
  const frame = page.frameLocator('[data-testid="iframe-app-preview"]');
  await expect(frame.getByTestId("app-preview")).toBeVisible({ timeout: 30_000 });
  // Pages Claude writes run in a sandboxed frame inside the preview.
  const appBody = frame.frameLocator('[data-testid="app-frame"]').locator("body");
  await expect(appBody).toContainText(/visitor/i, { timeout: 30_000 });
  const previewText = await appBody.innerText();
  console.log("RESULT preview mentions NDA:", /NDA/i.test(previewText), "| badge:", /badge/i.test(previewText));
  await expect(page.getByTestId("banner-preview-error")).toHaveCount(0);
  await page.getByTestId("button-device-phone").click();
  console.log("RESULT phone width:", (await page.getByTestId("iframe-app-preview").boundingBox())?.width);

  // 5. Restore checkpoint 1 (empty app), then back to checkpoint 2
  await page.getByTestId("tab-studio-checkpoints").click();
  await page.getByTestId("button-restore-1").click();
  await expect(page.getByTestId("checkpoint-3")).toBeVisible();
  await expect(frame.getByTestId("text-preview-empty")).toBeVisible({ timeout: 30_000 });
  await page.getByTestId("button-restore-2").click();
  await expect(page.getByTestId("checkpoint-4")).toBeVisible();
  await expect(frame.getByTestId("app-preview")).toBeVisible({ timeout: 30_000 });
  console.log("RESULT restore: checkpoint 3 empty, checkpoint 4 has the page again");

  // 6. Guardrail switch saves
  await page.getByTestId("tab-studio-guardrails").click();
  await page.getByTestId("switch-guardrail-publishNeedsApproval").click();
  const state1 = await (await page.request.get(`/api/app-studio/apps/${appId}`)).json();
  console.log("RESULT approval guardrail on:", state1.guardrails.publishNeedsApproval);
  await page.getByTestId("switch-guardrail-publishNeedsApproval").click();

  // 7. Publish: the page becomes a live custom page
  await page.getByTestId("button-publish").click();
  await expect(page.getByTestId("badge-studio-status")).toContainText("Live", { timeout: 30_000 });
  const apps = await (await page.request.get("/api/custom-apps")).json();
  const live = (Array.isArray(apps) ? apps : apps.data).find((a: any) => a.id === appId);
  console.log("RESULT published page ids:", live.pageIds.length);
  expect(live.pageIds.length).toBeGreaterThan(0);

  // 8. Playbook now has Claude's docs and the automatic change log
  const docs = (await (await page.request.get(`/api/app-studio/apps/${appId}/playbook`)).json()).data;
  console.log("RESULT playbook docs:", docs.map((d: any) => `${d.appId ? "app" : "company"}:${d.title}`).join(" | "));

  // The visitor rule is a platform-wide playbook document: remove it so it doesn't reach other apps.
  for (const d of docs.filter((d: any) => d.title === docTitle)) await page.request.delete(`/api/app-studio/playbook/${d.id}`);
});
