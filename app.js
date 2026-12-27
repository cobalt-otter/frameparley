import {
  $,
  btn,
  el,
  avatar,
  icon,
  initIcons,
  modal,
  setDialogBusy,
  paragraph,
  close,
  roleName,
  member,
  sequence,
  describe,
  toast,
  verdict,
} from "./ui.js"
import { createRoom, remote, request } from "./api.js"
import { Player } from "./player.js"
import { Discussion } from "./discussion.js"
import { exportDialog } from "./export.js"
import {
  comparisonDialog,
  decisionDialog,
  refreshDecisions,
  help,
  inviteDialog,
  showLink,
  uploadDialog,
  versionsDialog,
} from "./dialogs.js"

const demo = document.documentElement.dataset.demo === "true"
const params = new URL(location.href).searchParams
const roomId = params.get("room")
let token = new URLSearchParams(location.hash.slice(1)).get("access")
const invited = !demo && token != null
// While exchanging a link, a reload must not fall back to a different cookie.
if (location.hash) history.replaceState(null, "", location.pathname + (invited ? "" : location.search))
// Fragment navigation to the same room does not load a fresh document.
window.addEventListener("hashchange", () => {
  if (new URLSearchParams(location.hash.slice(1)).has("access")) location.reload()
})
let room,
  me,
  api,
  version,
  selected,
  player,
  discussion,
  writing = false,
  closed = false
const abort = new AbortController()
initIcons()
$("guide").onclick = help
$("dismiss").onclick = close
$("modal").onclose = () => {
  if ($("modal").open) return
  $("body").replaceChildren()
  document.body.append($("toast"))
}
// A confirmed sign-out or reset navigates away from the room. Keep the
// confirmation visible until it finishes, including time waiting on a lock.
function exitButton(label, action, style = "ghost", glyph) {
  const button = btn(
    label,
    async () => {
      button.disabled = true
      setDialogBusy(button, true)
      try {
        await action()
      } catch (error) {
        button.disabled = false
        setDialogBusy(button, false)
        if (!closed) toast(error.message)
      }
    },
    style,
    glyph,
  )
  return button
}
function offlineInfo() {
  modal(
    "Local demo",
    paragraph(
      "You’re exploring a fictional review of Orbit. Edits and imports stay in this browser’s IndexedDB, with no server or live collaborators. After the demo is cached, it can also run offline.",
    ),
    paragraph(
      "Both sample cuts use the synthetic Frameglint clip, with grayscale on the timing study. Use Versions to import your own practice cut.",
    ),
    btn(
      "Reset demo…",
      () => {
        modal(
          "Reset local demo?",
          paragraph("This removes all your demo feedback and imported videos in this browser."),
          exitButton("Remove demo changes", () => api.reset(), "accent", "refresh"),
        )
      },
      "ghost",
      "refresh",
    ),
  )
}
function account() {
  if (demo) return offlineInfo()
  modal(
    me.name,
    paragraph(roleName[me.role] + " · " + room.name),
    paragraph(
      "One identity per room in this browser. To return after signing out, reopen your private link.",
    ),
    exitButton("Sign out of this room", async () => {
      await api.leave()
      closed = true
      abort.abort()
      try {
        sessionStorage.removeItem(resumeKey())
      } catch {}
      location.replace("./")
    }),
  )
}
function connection(live) {
  const node = $("connection")
  node.hidden = false
  node.className = demo ? "demo" : live ? "live" : "retry"
  node.textContent = demo ? "Local demo" : live ? "Live" : "Reconnecting…"
  if ($("reviewWarning")) $("reviewWarning").hidden = live
  if (demo) {
    node.setAttribute("role", "button")
    node.tabIndex = 0
    node.onclick = offlineInfo
    node.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault()
        offlineInfo()
      }
    }
    node.title = "Demo storage and reset"
  }
}
// Remember navigation within this tab only. Do not persist private links,
// feedback or drafts in Web Storage.
function resumeKey() {
  return "fp-position-" + room.id + "-" + me.id
}
function remember() {
  if (closed || demo || !version) return
  try {
    sessionStorage.setItem(resumeKey(), JSON.stringify({ cut: version.id, ms: player.ms, selected }))
  } catch {}
}
window.addEventListener("pagehide", remember)
document.addEventListener("visibilitychange", () => {
  if (document.hidden) remember()
})
function lock(reason, requireLink = false) {
  if (closed) return
  if (requireLink) history.replaceState(null, "", location.pathname)
  closed = true
  abort.abort()
  player?.stop()
  close()
  $("studio").hidden = $("lobby").hidden = true
  for (const key of ["connection", "export", "share", "account"]) $(key).hidden = true
  $("loading").hidden = false
  $("loading").replaceChildren(
    el("h2", "", "Room unavailable"),
    paragraph(reason),
    requireLink
      ? paragraph("Reopen your private link to continue. This tab won’t use a saved browser session.")
      : btn("Retry", () => location.reload(), "ghost", "refresh"),
  )
  document.title = "FrameParley"
}
function jump(t) {
  selected = t.id
  player.seek(t.start)
  player.selected = t.id
  player.timeline()
  discussion.set(room, version, me, selected, true)
}
function render(d, vid = version?.id, focus, initial = false) {
  if (closed) return
  const before = room?.versions.length
  if (!room || d.room.revision >= room.revision) room = d.room
  if (before != null && before < room.versions.length && !demo) toast("New cut available in Versions.")
  me = member(room, d.me)
  const owner = me.role === "owner",
    writer = me.role !== "viewer"
  let resume
  if (initial && !demo) {
    try {
      resume = JSON.parse(sessionStorage.getItem(resumeKey()))
    } catch {}
    if (room.versions.some((v) => v.id === resume?.cut)) vid = resume.cut
    else resume = null
  }
  const cut = room.versions.find((v) => v.id === vid) || room.versions.at(-1)
  const changed = version?.id !== cut?.id
  version = cut
  if (changed) {
    selected = undefined
    discussion.reset()
  }
  if (initial && demo && version?.id === "orbit") selected = version.threads[1]?.id
  if (resume && version?.threads.some((t) => t.id === resume.selected)) selected = resume.selected
  if (focus) selected = focus
  document.title = room.name + " · FrameParley"
  $("roomName").textContent = room.name
  $("roomName").title = room.name
  $("loading").hidden = $("lobby").hidden = true
  $("studio").hidden = false
  $("source").hidden = !demo
  $("share").hidden = !owner || demo
  $("account").hidden = false
  describe($("account"), me.name + " · " + roleName[me.role])
  $("account").replaceChildren(avatar(me))
  $("noVideo").hidden = !!version
  $("noVideoText").textContent = owner
    ? "Import the first cut. Then invite a reviewer or share a view-only link."
    : "The room owner hasn’t added a cut yet. This page will update automatically."
  $("firstUpload").hidden = !owner
  for (const id of ["player", "versions", "compare", "decision", "export"]) $(id).hidden = !version
  $("viewOnly").hidden = writer
  $("composer").hidden = !writer || !version
  discussion.set(room, version, me, selected, Boolean(focus))
  if (!version) return
  $("versions").replaceChildren(icon("layers"), sequence(room, version), icon("down"))
  const behind = version.id !== room.versions.at(-1).id
  $("versions").classList.toggle("behind", behind)
  describe(
    $("versions"),
    sequence(room, version) +
      " · Versions · " +
      version.name +
      (behind ? " · Newer cut available" : ""),
  )
  const state = version.decisions.find((d) => d.author === me.id)?.value || "pending"
  $("decision").className = "ghost " + state
  $("decision").replaceChildren(
    icon("checkCircle"),
    state === "pending" ? "Review" : state === "changes" ? "Changes" : verdict[state],
    icon("down"),
  )
  const start = Number.isFinite(resume?.ms)
    ? resume.ms
    : initial && selected && demo
      ? version.threads[1].start
      : 0
  refreshDecisions(room, version)
  player.set(version, writer, selected, start)
}
async function act(data, focusAfter) {
  if (writing || closed) {
    toast("Wait for the previous action.")
    return
  }
  writing = true
  const vid = version?.id
  try {
    const d = await api.action({ ...data, version: vid })
    if (closed) return
    if (vid === version?.id) render(d, vid, focusAfter?.(d))
    else render(d)
    return d
  } catch (e) {
    if (!closed) {
      toast(
        e instanceof TypeError
          ? "Could not confirm the update. Check the room after reconnecting before retrying."
          : e.message,
      )
      if (version) discussion.list()
    }
  } finally {
    writing = false
  }
}
function switchTo(d, id) {
  if (version?.id === id) return
  const change = () => {
    close()
    render(d, id)
  }
  if (player.dirty)
    modal(
      "Discard your draft?",
      paragraph("Switching versions clears the unsent note and drawings."),
      btn("Discard and switch", change, "accent"),
    )
  else change()
}
function setup() {
  const compare = () =>
    comparisonDialog(
      room,
      version,
      player.ref,
      (id) => {
        const reference = room.versions.find((v) => v.id === id)
        if (id && (!reference || id === version.id)) {
          toast("That reference is no longer available. Choose another cut.")
          return
        }
        player.compare(room, reference)
      },
      demo,
    )
  player = new Player({ jump, compare, media: (v) => api.media(v) })
  discussion = new Discussion(jump, act)
  const upload = () =>
    uploadDialog(api, demo, (d) => {
      render(d)
      switchTo(d, d.id)
    })
  $("firstUpload").onclick = upload
  $("versions").onclick = () =>
    versionsDialog(
      room,
      version,
      me.role === "owner",
      (id) => switchTo({ room, me: me.id }, id),
      upload,
    )
  $("compare").onclick = compare
  $("decision").onclick = () => decisionDialog(room, version, me, act)
  $("export").onclick = () =>
    exportDialog(room, version, async () => {
      // Read through the adapter at click time, including while a poll is
      // waiting. A failed refresh must never produce a stale download.
      const requested = room.revision
      const d = await api.snapshot()
      if (closed || d.room.id !== room.id || d.me !== me.id || d.room.revision < requested)
        throw new Error("Review unavailable.")
      // A long poll may have already delivered a newer revision of this room.
      if (d.room.revision > room.revision) render(d)
      return room
    })
  $("account").onclick = account
  $("share").onclick = () => inviteDialog(room, act)
  $("composer").onsubmit = async (e) => {
    e.preventDefault()
    if ($("send").disabled) return
    if (player.draw.inProgress) {
      toast("Finish the drawing or press Escape before posting.")
      $("overlay").focus({ preventScroll: true })
      return
    }
    if (!player.commitRange()) return
    const draft = structuredClone(player.note)
    if (!draft.text) {
      toast("Write a note before posting.")
      return
    }
    const id = version.id
    const submitted = player.draftState
    const position = player.ms
    const thread = selected
    const unchanged = () => version.id === id && submitted === player.draftState
    const stillHere = () => !player.active && player.ms === position && !$("modal").open
    $("comment").readOnly = $("send").disabled = true
    try {
      const result = await act({ type: "note", ...draft }, (d) =>
        unchanged() && stillHere() && selected === thread ? d.id : undefined,
      )
      if (result && unchanged()) {
        player.clear()
        if (stillHere() && selected === result.id) player.seek(draft.start)
      }
    } finally {
      $("comment").readOnly = $("send").disabled = false
    }
  }
  window.addEventListener("keydown", (e) => {
    if (closed || !version || e.defaultPrevented) return
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && e.target.tagName === "TEXTAREA") {
      e.target.form.requestSubmit()
      return
    }
    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      $("modal").open ||
      e.target.closest("input,textarea,select")
    )
      return
    if (e.key === " " && e.target.closest("button,a,[role=button]")) return
    const shortcuts = {
      " ": () => player.toggle(),
      n: () => player.next(),
      arrowleft: () => player.step(e.shiftKey ? -1000 : -100),
      arrowright: () => player.step(e.shiftKey ? 1000 : 100),
      m: () => $("mute").click(),
      f: () => $("expand").click(),
      "?": help,
      escape: () => player.draw.select(0),
    }
    if (me.role !== "viewer") {
      shortcuts.i = () => player.setRange("in")
      shortcuts.o = () => player.setRange("out")
      for (let i = 1; i <= 5; i++) shortcuts[i] = () => player.draw.select(i - 1)
    }
    const handler = shortcuts[e.key.toLowerCase()]
    if (handler) {
      e.preventDefault()
      handler()
    }
  })
}
function start(d) {
  setup()
  render(d, undefined, undefined, true)
  connection(true)
  if (!demo) window.addEventListener("offline", () => connection(false), { signal: abort.signal })
  api.follow?.(() => room.revision, render, connection, abort.signal)
}
async function init() {
  if (!demo && !roomId && !invited) {
    $("loading").hidden = true
    $("lobby").hidden = false
    $("create").onsubmit = async (e) => {
      e.preventDefault()
      const form = e.target,
        b = form.querySelector("button")
      if (b.disabled) return
      b.disabled = true
      try {
        const info = await request("info")
        const d = await createRoom(Object.fromEntries(new FormData(form)))
        form.reset()
        history.replaceState(null, "", "?room=" + d.room.id)
        api = remote(d.room.id, lock, d.me, info.uploadLimit)
        start(d)
        showLink(d.room.id, d.token, true)
      } catch (e) {
        toast(e.message)
      } finally {
        b.disabled = false
      }
    }
    return
  }
  if (!demo && !/^[\w-]{16}$/.test(roomId)) throw new Error("Check the room URL.")
  api = demo ? (await import("./demo.js")).sandbox() : remote(roomId, lock)
  const state = await api.open(token)
  token = null
  if (invited) history.replaceState(null, "", "?room=" + state.room.id)
  start(state)
}
init().catch((e) => {
  token = null
  lock(e.message, invited || e.sessionLost)
})
