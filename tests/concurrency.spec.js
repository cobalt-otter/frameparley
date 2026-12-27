import { test, expect } from "@playwright/test"
import { spawnSync } from "node:child_process"
import { mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { live, button, create, dismiss, invite, send, upload, seek } from "./studio.js"
import { service } from "./fixture.js"

// Use a separate HTTP client so the real Set-Cookie response only reaches
// Chromium when we release it. A page's own request context shares its cookies.
async function holdResponse(page, request, endpoint) {
  const received = Promise.withResolvers()
  const deliver = Promise.withResolvers()
  await page.route(
    endpoint,
    async (route) => {
      const original = route.request()
      const response = await request.fetch(original, { headers: await original.allHeaders() })
      received.resolve(response.status())
      await deliver.promise
      await route.fulfill({ response })
    },
    { times: 1 },
  )
  return {
    received: received.promise,
    async release() {
      const result = page.waitForResponse(endpoint)
      deliver.resolve()
      return result
    },
  }
}

for (const operation of ["sign-out", "sign-in"]) {
  live(
    "a delayed reviewer " + operation + " cannot replace a later owner session",
    async ({ owner, request }) => {
      const guest = await invite(owner.page, "Morgan", "reviewer")
      const profile = owner.page.context()
      const first = await profile.newPage()
      const later = await profile.newPage()
      const leaving = operation === "sign-out"
      if (leaving) {
        await first.goto(guest)
        await first.locator("#account").click()
      }
      const held = await holdResponse(first, request, leaving ? /\/leave$/ : /\/session$/)
      if (leaving) await button(first, "Sign out of this room").click()
      else await first.goto(guest)
      expect(await held.received).toBe(leaving ? 204 : 200)
      try {
        await later.goto(owner.link)
        // Synchronize on either a queued change or an incorrectly completed
        // login. The final reload below verifies the actual browser cookie.
        await later.waitForFunction(
          async () =>
            !document.getElementById("studio").hidden ||
            (await navigator.locks.query()).pending.length > 0,
          undefined,
          { timeout: 5000 },
        )
      } finally {
        await held.release()
      }
      await expect(later.locator("#share")).toBeVisible()
      await later.reload()
      await expect(later.locator("#share")).toBeVisible()
      await expect(later.locator("#account")).toHaveAccessibleName(/Taylor.*Owner/)
    },
  )
}

test("a pending session only queues its own room in its own profile", async ({ browser, request }) => {
  const server = await service()
  const profile = await browser.newContext()
  const independent = await browser.newPage()
  try {
    const first = await profile.newPage()
    const other = await profile.newPage()
    const firstLink = await create(first, server)
    const otherLink = await create(other, server)
    expect(await first.evaluate(() => location.protocol === "http:" && window.isSecureContext)).toBe(
      true,
    )
    const pending = await profile.newPage()
    const held = await holdResponse(pending, request, /\/session$/)
    await pending.goto(firstLink)
    expect(await held.received).toBe(200)
    try {
      const separateRoom = await profile.newPage()
      await Promise.all([separateRoom.goto(otherLink), independent.goto(firstLink)])
      await expect(separateRoom.locator("#share")).toBeVisible()
      await expect(independent.locator("#share")).toBeVisible()
    } finally {
      await held.release()
    }
    await expect(pending.locator("#share")).toBeVisible()
  } finally {
    await independent.close()
    await profile.close()
    await server.close()
  }
})

for (const mode of ["missing", "denied"])
  live("session changes fail visibly with Web Locks " + mode, async ({ owner }) => {
    const guest = await invite(owner.page, "Morgan", "reviewer")
    const profile = owner.page.context()
    const p = await profile.newPage()
    await p.addInitScript(
      (mode) =>
        Object.defineProperty(navigator, "locks", {
          value:
            mode === "missing"
              ? undefined
              : {
                  request: () => Promise.reject(new DOMException("Denied", "SecurityError")),
                },
        }),
      mode,
    )
    let sent = 0
    p.on("request", (r) => {
      if (r.method() === "POST" && /\/(rooms|session|leave)$/.test(r.url())) sent++
    })
    await p.goto(guest)
    await expect(p.locator("#loading")).toContainText(/Web Locks/i)
    await expect(p.locator("#studio")).toBeHidden()
    await p.goto(owner.page.url())
    await p.locator("#account").click()
    await button(p, "Sign out of this room").click()
    await expect(p.locator("#modal")).toContainText(/Web Locks/i)
    await p.goto(new URL(owner.page.url()).origin)
    await p.getByLabel("Room name").fill("Other room")
    await p.getByLabel("Your display name").fill("New user")
    await p.getByLabel("Creation key").fill("synthetic-placeholder")
    await button(p, "Create private room").click()
    await expect(p.locator("#toast")).toContainText(/Web Locks/i)
    expect(sent).toBe(0)
    await owner.page.reload()
    await expect(owner.page.locator("#share")).toBeVisible()
  })

async function releaseAction(held, page) {
  const response = await held.release()
  await response.finished()
  // Cross the next paint so the completed fetch and its dialog handler run.
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
  )
}
for (const action of ["reply", "edit", "decision", "invitation"]) {
  live(
    "a delayed " + action + " leaves a newer reply editor intact",
    async ({ owner, reviewer, request }) => {
      const p = owner.page
      await send(p, "Opening")
      await send(reviewer, "Closing")
      const next = p.locator(".thread").filter({ hasText: "Closing" })
      await expect(next).toBeVisible()
      const held = await holdResponse(p, request, /\/actions$/)
      if (action === "decision") {
        await p.locator("#decision").click()
        await button(p, "Approve").click()
      } else if (action === "invitation") {
        await button(p, "Invite").click()
        await p.getByLabel("Display name", { exact: true }).fill("Morgan")
        await button(p, "Create invitation link").click()
      } else {
        const original = p.locator(".thread").filter({ hasText: "Opening" })
        await button(original, action === "edit" ? "Edit your note" : "Reply").click()
        await p.locator("#modal textarea").fill("Confirmed")
        await button(p, action === "edit" ? "Save edit" : "Post reply").click()
      }
      expect(await held.received).toBe(200)
      const field = p.locator("#modal textarea")
      try {
        await dismiss(p)
        await button(next, "Reply").click()
        await field.fill("Unsent second reply")
      } finally {
        await releaseAction(held, p)
      }
      await expect(field).toBeFocused()
      await expect(field).toHaveValue("Unsent second reply")
      await expect(p.locator("#modal blockquote")).toHaveText("Closing")
      await button(p, "Post reply").click()
      await expect(p.locator("#modal")).toBeHidden()
      await expect(reviewer.locator(".thread").filter({ hasText: "Closing" })).toContainText(
        "Unsent second reply",
      )
    },
  )
}

live(
  "a delayed post does not clear a newer unsent range or move the playhead",
  async ({ owner, reviewer, request }) => {
    const p = owner.page
    await seek(p, "00:01.400")
    await p.locator("#range").click()
    await p.locator("#comment").fill("Original span")
    const held = await holdResponse(p, request, /\/actions$/)
    await p.locator("#send").click()
    expect(await held.received).toBe(200)
    try {
      await expect(reviewer.locator(".thread .stamp")).toHaveText("00:01.400 – 00:02.400")
      await seek(p, "00:06.250")
      await p.getByLabel("Range end").fill("00:08.300")
    } finally {
      await releaseAction(held, p)
    }
    await expect(p.getByLabel("Range end")).toBeVisible()
    await expect(p.getByLabel("Range end")).toHaveValue("00:08.300")
    await expect(p.locator("#comment")).toHaveValue("Original span")
    await expect(p.locator("#clock")).toHaveText("00:06.250")
  },
)

live(
  "Compare keeps the active and reference labels across incoming room snapshots",
  async ({ owner, reviewer }) => {
    const p = owner.page
    await send(p, "First cut")
    await upload(p)
    await p.locator("#versions").click()
    await p.locator(".version").filter({ hasText: "V01" }).click()
    await p.locator("#compare").click()
    await send(reviewer, "New input")
    await expect(p.locator("#threads")).toContainText("New input")
    await button(p, "V02 · orbit").click()
    await expect(p.locator("#leftBadge")).toHaveText("V01 · Active")
    await expect(p.locator("#rightBadge")).toHaveText("V02 · Reference")
    await expect(p.locator("#versions")).toHaveAccessibleName(/V01.*Newer cut/)
  },
)

test("a missing server binary immediately explains the build step and cleans up", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "frameparley-unbuilt-"))
  try {
    const fixture = new URL("./fixture.js", import.meta.url).href
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import {service} from " +
          JSON.stringify(fixture) +
          "; try { await service() } catch (e) { console.error(e.message); process.exitCode=1 }",
      ],
      {
        cwd,
        timeout: 3000,
        encoding: "utf8",
        env: { ...process.env, TMPDIR: cwd, TEMP: cwd, TMP: cwd },
      },
    )
    expect(run.status).toBe(1)
    expect(run.stderr).toContain("go build -o frameparley .")
    expect(await readdir(cwd)).toEqual([])
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

for (const input of ["pointer", "keyboard"]) {
  live("a delayed post preserves an unfinished " + input + " drawing", async ({ owner, request }) => {
    const p = owner.page
    await seek(p, "00:01.400")
    await p.locator("#range").click()
    await p.locator("#comment").fill("Initial note")
    const held = await holdResponse(p, request, /\/actions$/)
    await p.locator("#send").click()
    expect(await held.received).toBe(200)
    try {
      await button(p, "Arrow (3)").click()
      if (input === "pointer") {
        const image = await p.locator("#overlay").boundingBox()
        await p.mouse.move(image.x + 40, image.y + 50)
        await p.mouse.down()
        await p.mouse.move(image.x + 155, image.y + 92)
      } else {
        await p.keyboard.press("Enter")
        await p.keyboard.press("ArrowRight")
      }
    } finally {
      await releaseAction(held, p)
    }
    if (input === "pointer") await p.mouse.up()
    else await p.keyboard.press("Enter")
    await expect(p.locator("#markCount")).toHaveText("1 drawn", { timeout: 1500 })
    await expect(p.locator("#video")).toHaveJSProperty("paused", true)
    await expect(p.locator("#comment")).toHaveValue("Initial note")
    await send(p, "See arrow")
    await expect(p.locator("#overlay path")).toHaveCount(1)
  })
}

live("posting while drawing asks to finish the active gesture", async ({ owner }) => {
  const p = owner.page
  await p.locator("#comment").fill("An unfinished arrow")
  await button(p, "Arrow (3)").click()
  await p.keyboard.press("Enter")
  await p.keyboard.press("ArrowRight")
  await p.locator("#send").click()
  await expect(p.locator("#toast")).toContainText("Finish", { timeout: 1500 })
  await expect(p.locator("#threads")).not.toContainText("An unfinished arrow")
  await expect(p.locator("#overlay")).toBeFocused()
  await p.keyboard.press("Enter")
  await expect(p.locator("#markCount")).toHaveText("1 drawn")
  await send(p, "A completed arrow")
})

live("cancelling a drag does not turn the release into a play command", async ({ owner }) => {
  const p = owner.page
  const overlay = p.locator("#overlay")
  const video = p.locator("#video")
  const image = await overlay.boundingBox()
  await video.evaluate((v) => (v.muted = true))
  for (const tool of ["Arrow (3)", "Rectangle (4)", "Ellipse (5)"]) {
    await button(p, tool).click()
    await p.mouse.move(image.x + 60, image.y + 70)
    await p.mouse.down()
    await p.mouse.move(image.x + 180, image.y + 150)
    await p.keyboard.press("Escape")
    await p.mouse.up()
    await expect(overlay).not.toHaveClass(/drawing/)
    await expect(p.locator("#markCount")).toHaveText("")
    expect(await video.evaluate((v) => v.paused)).toBe(true)
    await overlay.click()
    await expect(video).toHaveJSProperty("paused", false)
    await overlay.click()
    await expect(video).toHaveJSProperty("paused", true)
  }
})
