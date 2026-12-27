import { chromium } from "playwright"
import { pages } from "./fixture.js"
const site = await pages()
const browser = await chromium.launch()
try {
  for (const [width, height] of [
    [1440, 940],
    [390, 844],
    [1024, 768],
  ]) {
    const p = await browser.newPage({ viewport: { width, height } })
    p.on("console", (msg) => console.log(msg.text()))
    p.on("pageerror", (err) => console.error(err))
    await p.goto(site.url)
    await p.waitForSelector("#strip canvas", { timeout: 4000 }).catch(() => {})
    await p.waitForTimeout(700)
    console.log(
      await p.evaluate(() => [
        document.querySelector("video").currentTime,
        document.documentElement.scrollWidth,
        document.documentElement.scrollHeight,
        document.getElementById("overlay").getBoundingClientRect(),
      ]),
    )
    await p.screenshot({
      path: width === 1440 ? "docs/studio.png" : "test-results/studio-" + width + ".png",
      fullPage: width === 390,
    })
    await p.close()
  }
} finally {
  await browser.close()
  site.close()
}
