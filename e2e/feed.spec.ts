import { test, expect, type Page } from "@playwright/test";
import seed from "../src/data/0.json";
import { presets } from "../src/lib/topics";

const visible = (page: Page) => page.locator("article:visible");
async function screenshot(page: Page, name: string) {
  if (!process.env.SCREENSHOTS) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForLoadState("networkidle");
  await page.screenshot({
    path: "docs/screenshots/" + name + ".png",
    caret: "initial",
    animations: "disabled",
    fullPage: true,
  });
}
test("answer once and revisit with keyboard; inspect the real card", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(visible(page)).toContainText(seed.cards[0].card.question!);
  await screenshot(page, "feed");
  const options = visible(page).locator(".options button");
  await options.nth(seed.cards[0].card.correctIndex!).click();
  await expect(page.getByText("10 XP", { exact: true }).first()).toBeVisible();
  await expect(visible(page)).toContainText("Smart Fact");
  await expect(options.first()).toBeDisabled();
  await page.keyboard.press("ArrowDown");
  await expect(visible(page)).toContainText("Connect");
  await page.keyboard.press("ArrowUp");
  await expect(options.first()).toBeDisabled();
  await visible(page)
    .getByRole("button", { name: "Pipeline Inspector" })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    seed.cards[0].card.evidenceSpan!,
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("shuffle and solve Connect, then submit a Rare Air alias", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Next card", exact: true }).click();
  const game = visible(page);
  await expect(game.locator(".board button")).toHaveCount(16);
  await screenshot(page, "connect");
  await game.getByText("Shuffle").click();
  const groups = seed.cards[1].card.groups!;
  async function submit(items: string[]) {
    for (const name of items)
      await game.getByRole("button", { name, exact: true }).click();
    await game.getByText("Submit 4/4").click();
  }
  await submit([...groups[0].items.slice(0, 3), groups[1].items[0]]);
  await expect(game).toContainText("One away!");
  for (const group of groups) await submit(group.items);
  await expect(game).toContainText("Solved!");
  await page.keyboard.press("ArrowDown");
  const answer = seed.cards[2].card.validAnswers!.at(-1)!;
  await game
    .getByRole("textbox")
    .fill(answer.aliases[0] || answer.canonicalName);
  await game.getByRole("textbox").press("Enter");
  await expect(game).toContainText("RARE AIR! +100 XP");
  await game.getByText("Reveal rarity ladder").click();
  await expect(game.locator(".ladder a")).toHaveCount(
    seed.cards[2].card.validAnswers!.length,
  );
  await screenshot(page, "rare-air");
});
test("preset decks and custom input", async ({ page }) => {
  await page.goto("/");
  for (const name of presets) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(visible(page).locator(".hero")).toContainText(name);
  }
  await page.getByRole("button", { name: "Custom" }).click();
  await page.getByRole("textbox", { name: "Interest" }).fill("x");
  await expect(page.getByText("Generate deck")).toBeDisabled();
  await page.keyboard.press("Escape");
});
test("touch navigation fits a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const content = visible(page);
  await expect(content).toContainText("Swipe Trivia");
  await screenshot(page, "mobile");
  await content.dispatchEvent("touchstart", {
    touches: [{ clientX: 140, clientY: 490, identifier: 1 }],
  });
  await content.dispatchEvent("touchend", {
    changedTouches: [{ clientX: 142, clientY: 305, identifier: 1 }],
  });
  await expect(content).toContainText("Connect");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
test("rejects malformed input before contacting a provider", async ({
  request,
}) => {
  const result = await request.post("/api/feed", {
    data: { topic: "", round: -1 },
  });
  expect(result.status()).toBe(400);
});
test("navigate from measured aggregates to real failure examples", async ({
  page,
}) => {
  await page.goto("/evals");
  await expect(
    page.getByRole("heading", { name: "Engine benchmarks" }),
  ).toBeVisible();
  await expect(page.locator(".metrics tbody tr")).toHaveCount(9);
  await screenshot(page, "evals");
  const models = page.getByRole("combobox", { name: "Model" });
  if (await models.count()) {
    await models.selectOption({ index: 1 });
    await expect(page.locator(".metrics tbody tr")).toHaveCount(9);
    await models.selectOption({ index: 0 });
  }
  const category = page.getByRole("combobox", { name: "Category" });
  await category.selectOption({ index: 1 });
  const position = page.locator(".comparison .heading-row");
  if (await position.count()) {
    await page.getByRole("button", { name: "Next example" }).click();
    await expect(page.locator(".examples article")).toHaveCount(2);
  }
});
