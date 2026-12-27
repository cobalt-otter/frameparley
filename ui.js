// Only these fixed, original paths are rendered as icons. User text always
// goes through text nodes or native form values.
const icons = {
  play: "M6 4 20 12 6 20Z",
  pause: "M8 4v16M16 4v16",
  next: "M5 5 15 12 5 19ZM19 5v14",
  prev: "M19 5 9 12 19 19ZM5 5v14",
  skip: "M5 7h9l5 5-5 5M19 12H5",
  volume: "M3 9h4l5-5v16l-5-5H3ZM16 9q3 3 0 6M19 5q6 7 0 14",
  muted: "M3 9h4l5-5v16l-5-5H3ZM16 9l6 6m0-6-6 6",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6M9 21H3v-6",
  help: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3h.01",
  folder: "M3 19V5h7l2 3h9v11Z",
  users: "M3 20v-2q0-4 6-4t6 4v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 10h6m-3-3v6",
  layers: "M2 8 12 3l10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5",
  compare: "M3 5h6v14H3ZM15 5h6v14h-6ZM12 2v20",
  checkCircle: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12l3 3 5-6",
  chat: "M6 18H4q-2 0-2-2V6q0-2 2-2h16q2 0 2 2v10q0 2-2 2h-9l-5 4ZM7 10h10M7 14h5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  sort: "M2 6h12M2 11h9M2 16h5m11-12v16l-4-4m4 4 4-4",
  download: "M12 3v12l5-5m-5 5-5-5M3 15v5h18v-5",
  send: "M3 4l18 8-18 8 3-8ZM6 12h15",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
  pin: "M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 0 1 14 0M14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  arrow: "M4 20 20 4M8 4h12v12",
  box: "M4 4h16v16H4Z",
  ellipse: "M22 12a10 8 0 1 1-20 0 10 8 0 1 1 20 0",
  pointer: "M4 3l16 9-8 1-4 8Z",
  undo: "M4 10h11q6 0 6 5t-6 5h-4M9 5l-5 5 5 5",
  range: "M14 5h4v14h-4m-4 0H6V5h4M2 12h20",
  close: "M6 6l12 12M6 18 18 6",
  plus: "M12 4v16M4 12h16",
  code: "M7 6l-5 6 5 6M17 6l5 6-5 6M14 3l-4 18",
  film: "M3 4h18v16H3ZM7 4v16M17 4v16M3 9h4m10 0h4M3 15h4m10 0h4",
  check: "M4 12l5 5L20 6",
  down: "M6 9l6 6 6-6",
  reply: "M10 5l-7 6 7 6v-4q8 0 11 6 0-10-11-10Z",
  edit: "M4 16 16 4l4 4L8 20H4ZM13 7l4 4",
  refresh: "M20 10a8 8 0 1 0 0 5M20 4v6h-6",
  copy: "M8 8h12v13H8ZM16 5V3H4v14h1",
  eye: "M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
}
export const $ = (id) => document.getElementById(id)
export function svg(tag, attrs = {}) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag)
  for (const [a, v] of Object.entries(attrs)) node.setAttribute(a, v)
  return node
}
export function icon(name) {
  const item = svg("svg", { viewBox: "0 0 24 24", class: "icon", "aria-hidden": "true" })
  item.append(svg("path", { d: icons[name] }))
  if (name === "play") item.classList.add("fill")
  return item
}
export function el(tag, cls, ...kids) {
  const item = document.createElement(tag)
  if (cls) item.className = cls
  item.append(...kids)
  return item
}
export function btn(label, fn, cls = "ghost", glyph) {
  const b = el("button", cls, label)
  b.type = "button"
  b.onclick = fn
  if (glyph) b.prepend(icon(glyph))
  return b
}
export function tool(label, fn, glyph, cls = "plain") {
  return describe(btn("", fn, cls, glyph), label)
}
export function describe(node, label) {
  node.title = label
  node.setAttribute("aria-label", label)
  return node
}
export function initIcons() {
  document.querySelectorAll("[data-icon]").forEach((n) => n.prepend(icon(n.dataset.icon)))
}
export function avatar(m) {
  const initials = m.name
    .split(/\s+/)
    .slice(0, 2)
    .map((n) => [...n][0])
    .join("")
    .toUpperCase()
  return describe(el("span", "avatar tone" + (m.name.codePointAt(0) % 5), initials), m.name)
}
// All dialogs reuse one shell. Async completions must belong to its current
// contents, even when the same kind of editor has been reopened.
export function inDialog(node) {
  return $("modal").open && $("body").contains(node)
}
export function setDialogBusy(node, busy) {
  if (!inDialog(node)) return
  $("dismiss").disabled = busy
  $("modal").oncancel = busy ? (e) => e.preventDefault() : null
}
export function modal(title, ...kids) {
  $("dismiss").disabled = false
  $("modal").oncancel = null
  $("modalTitle").textContent = title
  $("body").replaceChildren(...kids)
  $("modal").showModal()
}
export const close = () => $("modal").close()
export const paragraph = (...kids) => el("p", "", ...kids)
let toastTimer
export function toast(message) {
  if ($("modal").open) $("modal").append($("toast"))
  $("toast").textContent = message
  $("toast").hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => ($("toast").hidden = true), 4200)
}
export function time(ms, full = true) {
  const pad = (n, k = 2) => String(n).padStart(k, "0")
  const v = Math.max(0, Math.round(ms))
  return (
    pad(Math.floor(v / 60000)) +
    ":" +
    pad(Math.floor(v / 1000) % 60) +
    (full ? "." + pad(v % 1000, 3) : "")
  )
}
export function parseTime(text) {
  const match = /^(?:(\d{1,3}):)?(\d{1,2})(?:\.(\d{1,3}))?$/.exec(text.trim())
  if (!match || +match[2] >= 60) return NaN
  return (+match[1] || 0) * 60000 + +match[2] * 1000 + Number((match[3] || "").padEnd(3, "0"))
}
export function stamp({ start, end }) {
  return time(start) + (end > start ? " – " + time(end) : "")
}
export const ordered = (v) => [...v.threads].sort((a, b) => a.start - b.start)
export const roleName = { owner: "Owner", reviewer: "Reviewer", viewer: "View only" }
export const verdict = { approved: "Approved", changes: "Changes requested", pending: "In review" }
export const size = (bytes) => (bytes / 1048576).toFixed(1) + " MiB"
export const palette = { orange: "#ff7544", blue: "#4f95ff", mint: "#10c7a0" }
// Live snapshots replace version objects, but an open dialog may still
// refer to the same cut through the previous object.
export function sequence(room, version) {
  const index = room.versions.findIndex((cut) => cut.id === version.id)
  return index < 0 ? "Unknown version" : "V" + String(index + 1).padStart(2, "0")
}
export const member = (room, id) => room.members.find((m) => m.id === id)
