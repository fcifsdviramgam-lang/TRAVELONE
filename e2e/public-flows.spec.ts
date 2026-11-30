import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("planner searches estimates, compares routes and closes the dialog", async ({ page }, testInfo) => {
  if (testInfo.project.name === "chromium") await page.setViewportSize({ width: 320, height: 800 });
  await page.goto("/plan?origin=Ahmedabad&destination=Mumbai");
  await page.getByRole("checkbox", { name: /Explore by city only/ }).check();
  await page.getByRole("button", { name: "Explore area estimates" }).click();
  await expect(page.getByText("Estimated total").first()).toBeVisible();
  await expect(page.getByText(/Estimates are planning examples/)).toBeVisible();
  const compareOptions = page.getByRole("checkbox", { name: /^Compare/ });
  await compareOptions.nth(0).check();
  await compareOptions.nth(1).check();
  await page.getByRole("button", { name: /^Compare (?:2 journeys|\(2\/4\))$/ }).click();
  const dialog = page.getByRole("dialog", { name: "Journey comparison" });
  await expect(dialog.getByRole("table")).toBeVisible();
  await dialog.getByRole("button", { name: "Close journey comparison" }).click();
  await expect(dialog).toBeHidden();
  const dimensions = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: innerWidth }));
  expect(dimensions.content).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test("planner fields and controls have accessible names", async ({ page }) => {
  await page.goto("/plan");
  await expect(page.getByRole("heading", { name: /Plan from door to door/ })).toBeVisible();
  const results = await new AxeBuilder({ page }).withRules([
    "landmark-one-main", "label", "select-name", "button-name", "link-name", "aria-valid-attr-value",
  ]).analyze();
  expect(results.violations).toEqual([]);
});

test("guest navigation preserves the protected destination", async ({ page }) => {
  await page.goto("/profile");
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile/);
  await expect(page.getByRole("button", { name: "Register", exact: true })).toBeVisible();
});
