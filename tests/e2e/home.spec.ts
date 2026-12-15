import { expect, test } from "@playwright/test";

test.describe("mobile home screen", () => {
  test("renders without errors, horizontal overflow, or tiny touch targets", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Captions that speak/ })).toBeVisible();
    await expect(page.getByTestId("device-readiness")).toBeVisible();

    // Dark theme
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(bg).toBe("rgb(11, 11, 18)");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#0b0b12");

    // No sideways scrolling on a 412px-wide phone.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // Bottom navigation: 4 tabs, each at least 44px tall (Android guideline 48dp).
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link")).toHaveCount(4);
    for (const link of await nav.getByRole("link").all()) {
      const box = (await link.boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");

    // The New project button is honestly disabled until Milestone 2.
    await expect(page.getByRole("button", { name: "New project" })).toBeDisabled();

    // Content must not be hidden behind the fixed nav: last section ends above it.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const navTop = (await nav.boundingBox())!.y;
    const lastBottom = await page.evaluate(() => {
      const s = document.querySelectorAll("main section");
      return s[s.length - 1].getBoundingClientRect().bottom;
    });
    expect(lastBottom).toBeLessThanOrEqual(navTop);

    expect(errors).toEqual([]);
  });

  test("bottom nav switches screens and marks the active tab", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Device" }).click();
    await expect(page).toHaveURL(/\/settings\/$/);
    await expect(nav.getByRole("link", { name: "Device" })).toHaveAttribute("aria-current", "page");
    await expect(page.getByText("H.264 encode 720p")).toBeVisible();
    await nav.getByRole("link", { name: "Home" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("install card falls back to manual instructions when Chrome offers no prompt", async ({ page }) => {
    // Headless Chromium never fires beforeinstallprompt, so the honest fallback must show.
    await page.goto("/");
    await expect(page.getByTestId("install-card")).toBeVisible();
    await expect(page.getByTestId("install-manual")).toContainText("Install app");
  });

  test("install button triggers the native prompt when Chrome offers one", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("install-card")).toBeVisible();
    // Dispatch a synthetic beforeinstallprompt shaped like Chrome's.
    await page.evaluate(() => {
      const ev = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
      (window as unknown as { __prompted: boolean }).__prompted = false;
      ev.prompt = async () => {
        (window as unknown as { __prompted: boolean }).__prompted = true;
      };
      ev.userChoice = Promise.resolve({ outcome: "dismissed", platform: "web" });
      window.dispatchEvent(ev);
    });
    await page.getByTestId("install-button").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __prompted: boolean }).__prompted)).toBe(true);
    await expect(page.getByText(/Install cancelled/)).toBeVisible();
    // A prompt can only be used once → back to manual instructions.
    await expect(page.getByTestId("install-manual")).toBeVisible();
  });
});
