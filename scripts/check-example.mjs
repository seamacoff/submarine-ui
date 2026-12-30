// Run from a project with Playwright installed. No service, authentication or network required.
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { mkdir } from "node:fs/promises";

const load = createRequire(resolve("package.json"));
const { chromium } = load(process.env.PLAYWRIGHT_MODULE || "playwright");
const axe = process.env.AXE_CORE_FILE;
const output = process.env.SUBMARINE_SHOTS;
if (output) await mkdir(output, { recursive: true });
const url = new URL("../assets/example.html", import.meta.url).href;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const widths = [1440, 1366, 1280, 1024, 981, 980, 768, 680, 390, 320];
try {
  for (const width of widths) {
    const page = await browser.newPage({
      locale: "ru-RU",
      viewport: { width, height: width === 1440 ? 900 : width === 1280 ? 720 : 768 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(5000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route(/^https?:/, (route) => {
      errors.push("Unexpected network request");
      return route.abort();
    });
    const $ = (selector) => page.locator(selector);
    const style = (selector, key) =>
      $(selector)
        .first()
        .evaluate((el, k) => getComputedStyle(el)[k], key);
    const focused = (selector) => $(selector).evaluate((el) => document.activeElement === el);
    const open = () => $("#modal").evaluate((d) => d.open);
    await page.goto(url);
    await page.evaluate(() => document.fonts.ready);
    if (axe) await page.addScriptTag({ path: resolve(axe) });

    async function check(key) {
      const result = await page.evaluate(async (scan) => {
        const violations = scan
          ? (
              await window.axe.run({
                runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
                resultTypes: ["violations"],
              })
            ).violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary])
          : [];
        return {
          violations,
          overflow: document.documentElement.scrollWidth > innerWidth + 1,
          fonts: [...document.fonts].filter((f) => f.status === "loaded").length,
          broken: [...document.images].filter((e) => !e.naturalWidth).length,
        };
      }, Boolean(axe));
      assert.deepEqual(
        result,
        { violations: [], overflow: false, fonts: 3, broken: 0 },
        key + " " + width + " " + JSON.stringify(result),
      );
      if (width === 1440 && output) await page.screenshot({ path: join(output, key + ".png") });
    }

    // A wrapped action can look visible but sit underneath the following status or table.
    async function checkActions() {
      for (const button of await $("#switch, #create, .tabs button, #reset").all()) {
        await button.click({ trial: true });
      }
    }
    await check("cabinet");
    await checkActions();
    if (width > 980) {
      assert.equal(await style("aside", "width"), "202px");
      assert.equal(await style("h1", "fontSize"), "24px");
      assert.equal(await style("#query", "height"), "34px");
      assert.equal(await style("#create", "backgroundColor"), "rgb(9, 100, 132)");
      assert.equal(await style(".num", "textAlign"), "end");
      assert.equal(await style("th + th", "borderLeftWidth"), "1px");
      assert.equal(await style("th", "position"), "sticky");
      assert.equal(await style("#rows td", "fontSize"), "13px");
      // A 24px row link plus cell padding and border can add one pixel.
      const heights = await $("#rows tr").evaluateAll((list) => list.map((row) => row.offsetHeight));
      assert(Math.min(...heights) >= 32 && Math.min(...heights) <= 34, "Single-line rows " + heights);
      assert(await $("#rows .open").evaluateAll((list) => list.every((btn) => btn.offsetHeight <= 25)));
      await $("#rail-toggle").click();
      assert.equal(await style("aside", "width"), "56px");
      assert.equal(await page.getByRole("link", { name: "Заявки", exact: true }).count(), 1);
      assert.equal(await $("#rail-toggle").getAttribute("aria-expanded"), "false");
      await check("rail");
      await $("#rail-toggle").press("Enter");
      assert.equal(await style("aside", "width"), "202px");
    }
    await $("#switch").click();
    assert.equal(await style("#create", "height"), "44px");
    assert.equal(await style("#create", "backgroundColor"), "rgb(73, 181, 228)");
    assert.equal(await $("#desk").isVisible(), false);
    await check("shift");
    await checkActions();
    await $("#switch").click();
    await $("#query").fill("нет такой заявки");
    assert.equal(await $("#rows tr").count(), 0);
    assert(await $("#empty").isVisible());
    await $("#reset").click();
    assert.equal(await $("#rows tr").count(), 12);
    await $("[data-group=done]").click();
    assert.equal(await $("#rows tr").count(), 3);
    await $("#reset").click();
    await $("#filter").selectOption({ label: "Нужны данные" });
    assert.equal(await $("#rows tr").count(), 3);
    const item = '[data-id="112"]';
    await $("#rows tr:first-child td:nth-child(2)").click();
    assert.equal(await $("#title").innerText(), "Заявка № 112");
    assert(await focused("#subject"));
    await page.keyboard.press("Escape");
    assert(await focused(item));
    await page.keyboard.press("Enter");
    await $("#subject").fill("   ");
    await $("#save").click();
    assert(await $("#error").isVisible());
    if ([1440, 320].includes(width)) await check("validation");
    const topic = "Обновить шаблон для новой фасовки";
    await $("#subject").fill(topic);
    await page.keyboard.press("Escape");
    await $("#discard[open]").waitFor();
    assert(await focused("#keep"));
    if ([1440, 320].includes(width)) await check("confirmation");
    await page.keyboard.press("Escape");
    await $("#subject:focus").waitFor();
    assert(await open());
    assert.equal(await $("#subject").inputValue(), topic);
    await $("#save").click();
    assert(await focused(item));
    assert.equal(await $("#rows tr").count(), 3);
    await page.keyboard.press("Enter");
    assert.equal(await $("#subject").inputValue(), topic);
    await $("#subject").fill("Отменённая правка");
    await $("#cancel").click();
    await $("#drop").click();
    await $("#modal[open]").waitFor({ state: "hidden" });
    assert(await focused(item));
    assert.equal(await $("#rows tr:first-child td:nth-child(2)").innerText(), topic);
    await $("#create").click();
    await $("#subject").fill("Заявка с длинным номером " + "Б".repeat(48));
    await $("#save").click();
    assert.equal(await $("#rows tr").count(), 3);
    assert.equal(await $("#filter").inputValue(), "Нужны данные");
    assert.match(await $("#note").innerText(), /113/);
    await $("#note button").click();
    assert.equal(await $("#rows tr").count(), 13);
    assert(await focused('[data-id="113"]'));
    await $("#switch").click();
    await check("long-title");
    assert.equal(await page.evaluate(() => scrollY), 0);
    await $("#switch").click();
    assert(await $("#desk").isVisible());
    assert.deepEqual(errors, []);
    console.log(width, "OK", axe ? "· axe-core" : "· axe-core отключён");
    await page.close();
  }
} finally {
  await browser.close();
}
