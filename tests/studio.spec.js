import { test, expect } from "@playwright/test"
import { readFile } from "node:fs/promises"
import { pages, service } from "./fixture.js"

import { sample, button, dismiss, create, upload, invite, draw, send, seek, live } from "./studio.js"

test("owner, reviewer and viewer share durable cuts with live authorization", async ({ browser }) => {
  const s = await service()
  const errors = []
  const pages = await Promise.all(Array.from({ length: 3 }, () => browser.newPage()))
  for (const p of pages) p.on("pageerror", (e) => errors.push(e.message))
  const [p, r, v] = pages
  try {
    const owner = await create(p, s)
    await upload(p, true)
    const reviewer = await invite(p, "Ali", "reviewer")
    const viewer = await invite(p, "Kit", "viewer")
    await r.goto(reviewer)
    await v.goto(viewer)
    await expect(r.locator("#share")).toBeHidden()
    await expect(v.locator("#viewOnly")).toBeVisible()
    for (const page of pages) {
      expect(page.url()).toBe(owner.split("#")[0])
      expect(await page.evaluate(() => document.cookie)).toBe("")
      await expect(page.locator("#connection")).toHaveText("Live")
    }
    await r.locator("#versions").click()
    await expect(button(r, "Import version")).toHaveCount(0)
    await dismiss(r)
    await seek(r, "00:02.000")
    await r.locator("#range").click()
    await draw(r, "Arrow (3)")
    await expect(r.locator("#overlay path")).toHaveCount(1)
    const note = "=FORMULA() <img src=x onerror=alert(1)>"
    await send(r, note)
    await expect(v.locator("#threads")).toContainText(note)
    await expect(p.locator("#threads")).toContainText(note)
    await expect(v.locator("#threads img")).toHaveCount(0)
    await expect(button(v, "Resolve thread")).toHaveCount(0)
    await expect(button(p, "Edit your note")).toHaveCount(0)
    await button(r, "Edit your note").click()
    await r.locator("#modal textarea").fill("=Keep the graph longer")
    await button(r, "Save edit").click()
    await expect(v.locator("#threads")).toContainText("=Keep the graph longer")
    await p.locator(".thread .stamp").click()
    await expect(p.locator("#overlay path")).toHaveCount(1)
    await expect(p.locator("#clock")).toHaveText("00:02.000")
    await button(p, "Reply").click()
    await p.locator("#modal textarea").fill("Adding a beat")
    await button(p, "Post reply").click()
    await expect(r.locator("#threads")).toContainText("Adding a beat")
    await button(r, "Resolve thread").click()
    await expect(button(p, "Reopen thread")).toBeVisible()
    await button(p, "Reopen thread").click()
    await expect(button(r, "Resolve thread")).toBeVisible()
    await r.locator("#decision").click()
    await button(r, "Request changes").click()
    await expect(r.locator("#decision")).toHaveText("Changes")
    await v.locator("#decision").click()
    await expect(v.locator("#modal")).toContainText("Changes requested")
    await expect(button(v, "Approve")).toHaveCount(0)
    await dismiss(v)
    await upload(p)
    await expect(p.locator("#versions")).toContainText("V02")
    await expect(p.locator("#count")).toHaveText("0")
    await p.locator("#compare").click()
    await button(p, "V01 · orbit").click()
    await seek(p, "00:04.000")
    await expect.poll(() => p.locator("#other").evaluate((v) => v.currentTime)).toBeCloseTo(4)
    expect(await p.locator("#other").evaluate((v) => v.muted)).toBe(true)
    await expect(r.locator("#versions")).toContainText("V01")
    await seek(r, "00:01.750")
    await s.restart()
    await r.reload()
    await expect(r.locator("#versions")).toContainText("V01")
    await expect(r.locator("#clock")).toHaveText("00:01.750")
    await expect(r.locator("#decision")).toHaveText("Changes")
    await expect(r.locator("#threads")).toContainText("Adding a beat")
    await send(r, "Still here")
    await expect(v.locator("#threads")).toContainText("Still here", { timeout: 15000 })
    await button(v, "Export").click()
    const wait = v.waitForEvent("download")
    await button(v, "CSV · milliseconds").click()
    const csv = await readFile(await (await wait).path(), "utf8")
    expect(csv).toContain("'=Keep the graph longer")
    expect(csv).toContain("Adding a beat")
    expect(csv).toContain("arrow")
    await dismiss(v)
    await button(p, "Invite").click()
    await button(p, "Revoke").first().click()
    await button(p, "Confirm revoke").click()
    await expect(r.locator("#loading")).toContainText("revoked")
    await r.goto(s.origin)
    await r.goto(reviewer)
    await expect(r.locator("#loading")).toContainText("revoked")
    await expect(v.locator("#threads")).toContainText("Still here")
    expect(errors).toEqual([])
  } finally {
    await Promise.all(pages.map((p) => p.close()))
    await s.close()
  }
})

test("Pages demo is self contained, offline, keyboard accessible and resettable", async ({
  page,
  context,
}) => {
  const site = await pages()
  const external = [],
    errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  page.on("request", (req) => {
    if (!req.url().startsWith(site.url) && !req.url().startsWith("blob:")) external.push(req.url())
  })
  try {
    await page.goto(site.url)
    await expect(page.locator("#connection")).toHaveText("Local demo")
    for (const id of ["#anchor", "#versions"]) {
      const control = page.locator(id)
      await expect(control).toBeVisible()
      const { text, label } = await control.evaluate((node) => ({
        text: node.innerText.trim(),
        label: node.getAttribute("aria-label"),
      }))
      expect(text.length).toBeGreaterThan(0)
      expect(label).toContain(text)
    }
    await expect(page.locator("#overlay rect")).toHaveCount(1)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await context.setOffline(true)
    await page.reload()
    await expect(page.locator("#strip canvas").first()).toBeVisible()
    await page.keyboard.press("n")
    await expect(page.locator("#clock")).toHaveText("00:06.440")
    await page.keyboard.press("2")
    await page.keyboard.press("ArrowRight")
    await page.keyboard.press("Enter")
    await expect(page.locator("#markCount")).toHaveText("1 drawn")
    await page.keyboard.press("Escape")
    await draw(page, "Ellipse (5)")
    await draw(page, "Rectangle (4)")
    await send(page, "Practice offline")
    await page.reload()
    await expect(page.locator("#threads")).toContainText("Practice offline")
    await page.locator("#searchBtn").click()
    await page.locator("#search").fill("Practice offline")
    await page.locator(".thread .stamp").click()
    await expect(page.locator("#overlay ellipse")).toHaveCount(1)
    await expect(page.locator("#overlay rect")).toHaveCount(1)
    await upload(page)
    await expect(page.locator("#versions")).toContainText("V03")
    await page.reload()
    await expect(page.locator("#versions")).toContainText("V03")
    await page.locator("#connection").click()
    await button(page, "Reset demo…").click()
    await button(page, "Remove demo changes").click()
    await expect(page.locator("#versions")).toContainText("V02")
    await expect(page.locator("#threads")).not.toContainText("Practice offline")
    expect(external).toEqual([])
    expect(errors).toEqual([])
  } finally {
    site.close()
  }
})
test("small viewport keeps controls and annotations within the image", async ({ browser }) => {
  const site = await pages()
  const p = await browser.newPage({
    viewport: { width: 360, height: 800 },
    hasTouch: true,
    isMobile: true,
  })
  try {
    await p.goto(site.url)
    await expect(p.locator("#overlay rect")).toHaveCount(1)
    expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
    await button(p, "Pin (2)").tap()
    await p.locator("#overlay").tap({ position: { x: 60, y: 100 } })
    await send(p, "Mobile pin")
    await p.setViewportSize({ width: 800, height: 490 })
    await expect
      .poll(() =>
        p
          .locator("#overlay")
          .evaluate((svg) => Number(svg.querySelector("circle")?.getAttribute("cx")) / svg.clientWidth),
      )
      .toBeCloseTo(60 / 336, 2)
  } finally {
    await p.close()
    site.close()
  }
})

test("invalid media, same-room link changes, sign-out and owner recovery", async ({ browser }) => {
  const s = await service()
  const p = await browser.newPage()
  const outsider = await browser.newPage()
  const errors = []
  p.on("pageerror", (e) => errors.push(e.message))
  try {
    const owner = await create(p, s)
    const bare = owner.split("#")[0]
    await outsider.goto(bare)
    await expect(outsider.locator("#loading")).toContainText("Access expired")
    await expect(outsider.locator("#studio")).toBeHidden()
    await button(p, "Import a video").click()
    const input = p.locator('[type="file"]')
    await input.setInputFiles({
      name: "broken.webm",
      mimeType: "video/webm",
      buffer: Buffer.from("deliberately invalid"),
    })
    await button(p, "Import version").click()
    await expect(p.locator("#modal")).toContainText("Use a playable")
    await input.setInputFiles({
      name: "large.mp4",
      mimeType: "video/mp4",
      buffer: Buffer.alloc(3 * 1024 * 1024 + 1),
    })
    await button(p, "Import version").click()
    await expect(p.locator("#modal")).toContainText("file size")
    await dismiss(p)
    await upload(p, true)
    await expect(p.locator("#versions")).toContainText("V01")
    await p.locator("#play").click()
    await expect
      .poll(() => p.locator("video#video").evaluate((video) => video.currentTime))
      .toBeGreaterThan(0)
    await p.locator("#scrub").click()
    await expect.poll(() => p.locator("#video").evaluate((v) => v.currentTime)).toBeCloseTo(6, 1)
    await send(p, "Welcome to **Orbit**")
    const guest = await invite(p, "Fin", "viewer")
    await p.goto(guest)
    await expect(p.locator("#viewOnly")).toBeVisible()
    await expect(p.locator("#share")).toBeHidden()
    await button(p, "Export").click()
    const download = p.waitForEvent("download")
    await button(p, "Markdown").click()
    const md = await readFile(await (await download).path(), "utf8")
    expect(md).toContain("Welcome to \\*\\*Orbit\\*\\*")
    expect(md).not.toContain("#access")
    await dismiss(p)
    await p.locator("#account").click()
    await button(p, "Sign out of this room").click()
    await expect(p.locator("#create")).toBeVisible()
    await p.goto(bare)
    await expect(p.locator("#loading")).toContainText("Access expired")
    await p.goto(owner)
    await expect(p.locator("#share")).toBeVisible()
    await expect(p.locator("#threads")).toContainText("Welcome to **Orbit**")
    expect(errors).toEqual([])
  } finally {
    await p.close()
    await outsider.close()
    await s.close()
  }
})

live(
  "live feedback preserves the range under the cursor and posts those exact times",
  async ({ owner, reviewer }) => {
    const p = owner.page
    await seek(p, "00:01.400")
    await p.locator("#range").click()
    await draw(p, "Arrow (3)")
    await p.locator("#comment").fill("Keep this span")
    const out = p.getByLabel("Range end")
    await out.fill("00:07.111")
    await send(reviewer, "Sound cue")
    await expect(p.locator("#threads")).toContainText("Sound cue")
    expect.soft(await out.inputValue()).toBe("00:07.111")
    await expect(out).toBeFocused()
    await expect(p.locator("#markCount")).toHaveText("1 drawn")
    await p.locator("#send").click()
    const posted = reviewer.locator(".thread").filter({ hasText: "Keep this span" })
    await expect(posted).toBeVisible()
    expect(await posted.locator(".stamp").textContent()).toBe("00:01.400 – 00:07.111")
  },
)

async function decide(p, choice) {
  await p.locator("#decision").click()
  await button(p, choice).click()
  await expect(p.locator("#modal")).toBeHidden()
}
async function downloadReport(p, kind) {
  const pending = p.waitForEvent("download")
  await button(p, kind).click()
  const file = await pending
  return readFile(await file.path(), "utf8")
}

live(
  "open Review and Export follow the selected cut through remote decisions and uploads",
  async ({ owner, reviewer }) => {
    const p = owner.page
    await reviewer.locator("#decision").click()
    await button(reviewer, "Approve").focus()
    await decide(p, "Approve")
    await send(p, "First note")
    await expect(reviewer.locator("#threads")).toContainText("First note")
    expect.soft(await reviewer.locator("#body").textContent()).toContain("Approved")
    await expect(button(reviewer, "Approve")).toBeFocused()
    await dismiss(reviewer)
    await button(reviewer, "Export").click()
    await decide(p, "Request changes")
    await send(p, "Latest note")
    await upload(p)
    await send(p, "Only on the second cut")
    await expect(reviewer.locator("#versions")).toHaveAccessibleName(/V01.*Newer cut/)
    await expect(reviewer.locator("#threads")).toContainText("Latest note")
    for (const kind of ["Markdown", "CSV · milliseconds"]) {
      const result = await downloadReport(reviewer, kind)
      expect.soft(result).toContain("Latest note")
      expect.soft(result).toContain("Changes requested")
      expect.soft(result).not.toContain("Approved")
      expect.soft(result).not.toContain("Only on the second cut")
    }
  },
)

test("demo edits in another tab discover the imported video and its actual running time", async ({
  page,
  context,
}) => {
  const site = await pages()
  const second = await context.newPage()
  try {
    await page.goto(site.url)
    await expect(page.locator("#versions")).toContainText("V02")
    await second.goto(site.url)
    await expect(second.locator("#versions")).toContainText("V02")
    // Change the WebM TimestampScale from 1ms to 0.2ms in an in-memory copy
    // of the supplied synthetic Orbit clip, giving a distinct 2.4s import.
    const clip = await readFile(sample)
    const scale = clip.indexOf(Buffer.from("2ad7b1830f4240", "hex"))
    expect(scale).toBeGreaterThan(0)
    clip.writeUIntBE(200000, scale + 4, 3)
    await page.locator("#versions").click()
    await button(page, "Import version").click()
    await page
      .locator('[type="file"]')
      .setInputFiles({ name: "Fast.webm", mimeType: "video/webm", buffer: clip })
    await button(page, "Import version").click()
    await expect(page.locator("#versions")).toContainText("V03")
    await expect.poll(() => page.locator("#video").evaluate((v) => v.duration)).toBeCloseTo(2.4)
    await send(second, "Still on the color pass")
    await second.locator("#compare").click()
    await button(second, "V03 · Fast").click()
    await expect.poll(() => second.locator("#other").evaluate((v) => v.duration)).toBeCloseTo(2.4)
    expect(await second.locator("#video").evaluate((v) => v.duration)).toBe(12)
    await second.locator("#versions").click()
    await second.locator(".version").filter({ hasText: "Fast" }).click()
    await expect(second.locator("#versions")).toContainText("V03")
    await expect(second.locator("#duration")).toContainText("00:02.400")
    await expect
      .poll(() => second.locator("#video").evaluate((v) => v.readyState))
      .toBeGreaterThanOrEqual(2)
    expect(await second.locator("#video").evaluate((v) => v.duration)).toBeCloseTo(2.4)
  } finally {
    await second.close()
    site.close()
  }
})

async function restoreOwner({ page, link }) {
  // A same-document fragment change triggers an asynchronous reload. Wait
  // for the new session cookie rather than reading the previous tab's UI.
  const session = page.waitForResponse(/\/session$/)
  await page.goto(link)
  expect((await session).status()).toBe(200)
  await expect(page.locator("#share")).toBeVisible()
}

live("a stale tab cannot sign a newer browser identity out", async ({ owner }) => {
  const p = owner.page
  const guest = await invite(p, "Ali", "reviewer")
  const stale = await p.context().newPage()
  const started = stale.waitForRequest(/\/state\?after=/)
  await stale.goto(guest)
  await started
  await stale.locator("#account").click()
  await restoreOwner(owner)
  const leaving = stale.waitForResponse(/\/leave$/)
  await button(stale, "Sign out of this room").click()
  expect((await leaving).status()).toBe(409)
  await expect(stale.locator("#loading")).toContainText(/identit/i)
  await p.reload()
  await expect(p.locator("#share")).toBeVisible()
})

live("opening a revoked link never silently resumes a saved owner identity", async ({ owner }) => {
  const p = owner.page
  const guest = await invite(p, "Ali", "reviewer")
  await button(p, "Invite").click()
  await button(p, "Revoke").click()
  await button(p, "Confirm revoke").click()
  await expect(button(p, "Confirm revoke")).toHaveCount(0)
  const blocked = await p.context().newPage()
  await blocked.goto(guest)
  await expect(blocked.locator("#loading")).toContainText("revoked")
  await expect(button(blocked, "Retry")).toHaveCount(0)
  await expect(blocked.locator("#studio")).toBeHidden()
  await expect(blocked.locator("#loading")).toContainText("valid invitation")
  await blocked.reload()
  await expect(blocked.locator("#create")).toBeVisible()
  await blocked.goto(p.url() + "#access=")
  await expect(blocked.locator("#loading")).toContainText("valid invitation")
  await expect(blocked.locator("#studio")).toBeHidden()
  await p.reload()
  await expect(p.locator("#share")).toBeVisible()
})

live("an incomplete range cannot silently post its previous endpoint", async ({ owner }) => {
  const p = owner.page
  await p.locator("#comment").fill("Draft during correction")
  await p.locator("#range").click()
  await p.getByLabel("Range end").fill("00:0.")
  await p.locator("#send").click()
  await expect(p.locator("#comment")).toHaveValue("Draft during correction")
  await expect(p.getByLabel("Range end")).toHaveValue("00:0.")
  await expect(p.locator("#threads")).not.toContainText("Draft during correction")
  await p.getByLabel("Range end").fill("00:03.010")
  await p.locator("#send").click()
  await expect(p.locator(".thread .stamp")).toHaveText("00:00.000 – 00:03.010")
})

live(
  "a disconnected export waits for a fresh copy and preserves the draft for retry",
  async ({ owner, reviewer }) => {
    const p = owner.page
    await p.locator("#comment").fill("Unsent note")
    await button(p, "Export").click()
    const downloads = []
    p.on("download", (file) => downloads.push(file))
    await p.context().setOffline(true)
    await button(p, "Markdown").click()
    await expect(p.locator("#modal")).toContainText(/couldn’t refresh|could not refresh/i, {
      timeout: 3000,
    })
    expect(downloads).toHaveLength(0)
    await send(reviewer, "Written while disconnected")
    await p.context().setOffline(false)
    expect(await downloadReport(p, "Markdown")).toContain("Written while disconnected")
    await dismiss(p)
    await expect(p.locator("#comment")).toHaveValue("Unsent note")
  },
)

live("export checks the browser identity even when a long poll has not returned", async ({ owner }) => {
  const guest = await invite(owner.page, "Ali", "reviewer")
  const stale = await owner.page.context().newPage()
  const started = stale.waitForRequest(/\/state\?after=/)
  await stale.goto(guest)
  await started
  await button(stale, "Export").click()
  await restoreOwner(owner)
  const downloads = []
  stale.on("download", (file) => downloads.push(file))
  await button(stale, "Markdown").click()
  await expect(stale.locator("#loading")).toContainText(/identit/i, { timeout: 3000 })
  expect(downloads).toHaveLength(0)
  await owner.page.reload()
  await expect(owner.page.locator("#share")).toBeVisible()
})

test("a demo reset in another tab cannot redirect an old draft into the new room", async ({
  page,
  context,
}) => {
  const site = await pages()
  const stale = await context.newPage()
  try {
    await page.goto(site.url)
    await expect(page.locator("#versions")).toContainText("V02")
    await stale.goto(site.url)
    await stale.locator("#comment").fill("Old draft")
    await page.locator("#connection").click()
    await button(page, "Reset demo…").click()
    await Promise.all([page.waitForEvent("load"), button(page, "Remove demo changes").click()])
    await expect(page.locator("#versions")).toContainText("V02")
    await stale.locator("#send").click()
    await expect(stale.locator("#toast")).toContainText(/reset/)
    await expect(stale.locator("#comment")).toHaveValue("Old draft")
    await page.reload()
    await expect(page.locator("#count")).toHaveText("5")
  } finally {
    await stale.close()
    site.close()
  }
})

test("an open demo export reads feedback saved in the second offline tab", async ({
  page,
  context,
}) => {
  const site = await pages()
  const second = await context.newPage()
  try {
    await page.goto(site.url)
    await button(page, "Export").click()
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await second.goto(site.url)
    await expect(second.locator("#versions")).toContainText("V02")
    await context.setOffline(true)
    await send(second, "Offline addition")
    expect(await downloadReport(page, "Markdown")).toContain("Offline addition")
  } finally {
    await second.close()
    site.close()
  }
})

live("live updates and a failed post leave an open reply editable", async ({ owner, reviewer }) => {
  const p = owner.page
  await send(reviewer, "Review this moment")
  await button(p, "Reply").click()
  const field = p.locator("#modal textarea")
  await field.fill("Not yet posted")
  await decide(reviewer, "Approve")
  await send(reviewer, "Second cue")
  await expect(p.locator("#threads")).toContainText("Second cue")
  await expect(field).toBeFocused()
  await expect(field).toHaveValue("Not yet posted")
  await p.context().setOffline(true)
  await button(p, "Post reply").click()
  await expect(p.locator("#toast")).toContainText(/could not confirm/i)
  await expect(field).toHaveValue("Not yet posted")
  await p.context().setOffline(false)
  await button(p, "Post reply").click()
  await expect(p.locator("#modal")).toBeHidden()
  await expect(reviewer.locator(".thread").filter({ hasText: "Review this moment" })).toContainText(
    "1 reply",
  )
})

live("a newer live revision can overtake an in-flight export read", async ({ owner, reviewer }) => {
  const p = owner.page
  await button(p, "Export").click()
  // Delay only delivery of the genuine server snapshot, keeping live polls open.
  const snapshot = Promise.withResolvers()
  const deliver = Promise.withResolvers()
  await p.route(
    /\/state$/,
    async (route) => {
      const response = await route.fetch()
      snapshot.resolve()
      await deliver.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  const download = p.waitForEvent("download", { timeout: 7000 })
  try {
    await button(p, "Markdown").click()
    await snapshot.promise
    await send(reviewer, "Arrived before download")
    await expect(p.locator("#threads")).toContainText("Arrived before download")
  } finally {
    deliver.resolve()
  }
  const text = await readFile(await (await download).path(), "utf8")
  expect(text).toContain("Arrived before download")
})
