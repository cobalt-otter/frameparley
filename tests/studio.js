import { test, expect } from "@playwright/test"
import { service } from "./fixture.js"

const sample = "demo/orbit.webm"
const button = (p, name) => p.getByRole("button", { name, exact: true })
const dismiss = (p) => p.locator("#dismiss").click()
async function create(p, s) {
  await p.goto(s.origin)
  await p.getByLabel("Room name").fill("Test Screening")
  await p.getByLabel("Your display name").fill("Taylor")
  await p.getByLabel("Creation key").fill(s.key)
  await button(p, "Create private room").click()
  const link = await p.getByLabel("Private link").inputValue()
  await dismiss(p)
  return link
}
async function upload(p, first = false) {
  if (first) await button(p, "Import a video").click()
  else {
    await p.locator("#versions").click()
    await button(p, "Import version").click()
  }
  await p.locator('[type="file"]').setInputFiles(sample)
  await button(p, "Import version").click()
  await expect(p.locator("#modal")).not.toBeVisible()
  await expect.poll(() => p.locator("#video").evaluate((v) => v.readyState)).toBeGreaterThanOrEqual(2)
}
async function invite(p, name, role) {
  await button(p, "Invite").click()
  await p.getByLabel("Display name", { exact: true }).fill(name)
  await p.getByLabel("Access").selectOption(role)
  await button(p, "Create invitation link").click()
  const link = await p.getByLabel("Private link").inputValue()
  await dismiss(p)
  return link
}
async function draw(p, name) {
  await button(p, name).click()
  const r = await p.locator("#overlay").boundingBox()
  await p.mouse.move(r.x + r.width * 0.3, r.y + r.height * 0.4)
  await p.mouse.down()
  await p.mouse.move(r.x + r.width * 0.7, r.y + r.height * 0.6)
  await p.mouse.up()
}
async function send(p, text) {
  await p.locator("#comment").fill(text)
  await p.locator("#send").click()
  await expect(p.locator("#comment")).toHaveValue("")
  await expect(p.locator("#threads")).toContainText(text)
}
async function seek(p, time) {
  await p.locator("#clock").click()
  await p.locator("#modal input").fill(time)
  await button(p, "Seek").click()
  await expect(p.locator("#clock")).toHaveText(time)
}

// Keep test processes, temporary storage and browser profiles independent even
// when a case times out. Only tests of cookie replacement share a context.
const live = test.extend({
  owner: async ({ browser }, use) => {
    const server = await service()
    const profile = await browser.newContext()
    try {
      const page = await profile.newPage()
      const link = await create(page, server)
      await upload(page, true)
      await use({ page, link })
    } finally {
      await profile.close()
      await server.close()
    }
  },
  reviewer: async ({ owner, browser }, use) => {
    const p = await browser.newPage()
    try {
      await p.goto(await invite(owner.page, "Ali", "reviewer"))
      await expect(p.locator("#connection")).toHaveText("Live")
      await use(p)
    } finally {
      await p.close()
    }
  },
})

export { sample, button, dismiss, create, upload, invite, draw, send, seek, live }
