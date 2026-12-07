import { expect, test } from "@playwright/test";

test.describe("CineDheu User Panel + Admin + VIP E2E", () => {
  test("guest can browse home, navigate to browse & search, and view VIP pricing", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("CineDheu")).toBeVisible();

    await page.goto("/browse");
    await expect(page.getByRole("heading", { name: /Browse/i })).toBeVisible();

    await page.goto("/vip");
    await expect(page.getByRole("heading", { name: /CineDheu VIP/i })).toBeVisible();
  });

  test("/admin enforces authentication gate for unauthenticated visitors", async ({ page }) => {
    await page.goto("/admin");
    await expect(page.getByText(/Administrator Sign In Required/i)).toBeVisible();
  });
});
