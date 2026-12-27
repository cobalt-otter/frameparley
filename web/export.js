import { inDialog, member, ordered, stamp, sequence, verdict, btn, modal, paragraph } from "./ui.js"

function md(s) {
  // Quoting the punctuation also prevents uploaded review text becoming HTML.
  return String(s)
    .replace(/[\\`*_{}[\]()#+.!|>~<-]/g, "\\$&")
    .replace(/\r?\n|\r/g, "  \n  ")
}
function csv(s) {
  let value = String(s)
  if (/^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(value)) value = "'" + value
  return '"' + value.replaceAll('"', '""') + '"'
}
export function report(room, v, kind) {
  const name = (id) => member(room, id).name
  const rows = [
    [
      "Room",
      "Version",
      "Thread",
      "In ms",
      "Out ms",
      "Status",
      "Resolved by",
      "Type",
      "Author",
      "UTC",
      "Text",
      "Normalized drawings",
    ],
  ]
  const lines = [
    "# " + md(room.name) + " · " + sequence(room, v) + " / " + md(v.name),
    "",
    "## Decisions",
    "",
  ]
  for (const d of v.decisions) {
    const label = verdict[d.value]
    lines.push("- " + md(name(d.author)) + " — " + label)
    rows.push([
      room.name,
      v.name,
      "",
      "",
      "",
      "",
      "",
      "Decision",
      name(d.author),
      new Date(d.created).toISOString(),
      label,
      "",
    ])
  }
  if (!v.decisions.length) lines.push("No decisions recorded.")
  lines.push("", "## Feedback", "")
  for (const t of ordered(v)) {
    const status = t.resolved ? "Resolved" : "Open",
      by = t.resolver ? name(t.resolver) : ""
    lines.push("### " + stamp(t) + " · " + status + (by ? " by " + md(by) : ""), "")
    t.posts.forEach((p, i) => {
      const utc = new Date(p.created).toISOString()
      lines.push(
        "- **" + md(name(p.author)) + "** · " + utc + " — " + md(p.text) + (p.edit ? " (edited)" : ""),
      )
      rows.push([
        room.name,
        v.name,
        t.id,
        t.start,
        t.end,
        status,
        by,
        i ? "Reply" : "Note",
        name(p.author),
        utc,
        p.text,
        i ? "" : JSON.stringify(t.marks),
      ])
    })
    if (t.marks.length)
      lines.push("", "Drawings (normalized x, y to u, v): `" + JSON.stringify(t.marks) + "`")
    lines.push("")
  }
  return kind === "md"
    ? lines.join("\n")
    : "\uFEFF" + rows.map((row) => row.map(csv).join(",")).join("\r\n")
}
function save(room, v, kind) {
  const type = kind === "md" ? "text/markdown" : "text/csv"
  const url = URL.createObjectURL(new Blob([report(room, v, kind)], { type: type + ";charset=utf-8" }))
  const a = document.createElement("a")
  a.href = url
  a.download = "FrameParley-" + sequence(room, v) + "." + kind
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
export function exportDialog(room, v, snapshot) {
  const status = paragraph()
  status.setAttribute("role", "status")
  status.hidden = true
  const markdown = btn("Markdown", () => download("md"), "accent", "download")
  const csv = btn("CSV · milliseconds", () => download("csv"), "ghost", "download")
  async function download(kind) {
    markdown.disabled = csv.disabled = true
    status.hidden = false
    status.textContent = "Checking for the latest feedback…"
    try {
      const latest = await snapshot()
      // Closing or replacing this dialog cancels the pending download.
      if (!inDialog(status)) return
      const cut = latest.versions.find((cut) => cut.id === v.id)
      if (latest.id !== room.id || !cut) throw new Error("Cut unavailable.")
      save(latest, cut, kind)
      status.hidden = true
    } catch {
      status.textContent =
        "Could not refresh this cut. No file was downloaded. Check your connection or local storage and try again."
    } finally {
      markdown.disabled = csv.disabled = false
    }
  }
  modal(
    "Export " + sequence(room, v),
    paragraph(
      "All feedback, replies, decisions and drawing coordinates for " +
        v.name +
        ". No video or access links are included.",
    ),
    status,
    markdown,
    csv,
  )
}
