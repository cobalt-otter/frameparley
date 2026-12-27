import {
  $,
  el,
  icon,
  tool,
  describe,
  btn,
  modal,
  inDialog,
  setDialogBusy,
  paragraph,
  close,
  avatar,
  toast,
  roleName,
  size,
  sequence,
  time,
  member,
  verdict,
} from "./ui.js"

export function help() {
  const rows = [
    ["Space", "Play / pause"],
    ["←  →", "Step 100 ms · Shift for 1 s"],
    ["N", "Next open thread"],
    ["I  O", "Set range in / out"],
    ["1 – 5", "Select, pin, arrow, box, ellipse"],
    ["Arrows", "Move drawing cursor · Shift for 5%"],
    ["Enter", "Place pin or set shape corners"],
    ["Esc", "Leave drawing mode"],
    ["M  F", "Mute / full screen"],
    ["Ctrl / ⌘ Enter", "Post note or reply"],
    ["?", "Open this guide"],
  ]
  const list = el("div", "shortcuts")
  for (const [key, desc] of rows) list.append(el("kbd", "", key), el("span", "", desc))
  modal(
    "Review guide",
    paragraph(
      "Click a timecode to see a thread. Pause, choose a tool and draw on the active picture. Add a note to save the drawings. Starting a note locks its timestamp. Click the time above your draft to retime it.",
    ),
    list,
    paragraph(
      "Times are measured in milliseconds. Point drawings stay visible for 380 ms. Range drawings last from in to out.",
    ),
  )
}

export function showLink(id, token, owner) {
  const link = el("input")
  link.readOnly = true
  link.setAttribute("aria-label", "Private link")
  link.value = new URL("?room=" + id + "#access=" + token, location.href).href
  link.onclick = () => link.select()
  const copy = btn(
    "Copy private link",
    async () => {
      try {
        await navigator.clipboard.writeText(link.value)
        if (inDialog(copy)) copy.textContent = "Copied"
      } catch {
        if (!inDialog(link)) return
        link.select()
        copy.textContent = "Select and copy the link above"
      }
    },
    "accent",
    "copy",
  )
  modal(
    owner ? "Save your owner link" : "Invitation ready",
    paragraph(
      owner
        ? "Save this link in a private place before closing. It is your only way back after the cookie expires."
        : "Give this link to one person through a trusted channel. It includes all versions in this room, including future ones.",
    ),
    link,
    copy,
    paragraph(
      "Anyone with the complete link can act as this person. It is only shown once. Loopback links work on this computer only.",
    ),
  )
}
export function inviteDialog(room, act) {
  const name = el("input")
  name.required = true
  name.maxLength = 40
  name.placeholder = "One name for each link"
  const role = el("select")
  role.append(
    new Option("Reviewer · write and decide", "reviewer"),
    new Option("View only · read and export", "viewer"),
  )
  const submit = el("button", "accent", "Create invitation link")
  const form = el(
    "form",
    "stack",
    el("label", "", "Display name", name),
    el("label", "", "Access", role),
    submit,
  )
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (submit.disabled) return
    submit.disabled = name.disabled = role.disabled = true
    try {
      const d = await act({ type: "invite", name: name.value, role: role.value })
      if (!d) return
      if (inDialog(form)) showLink(room.id, d.token, false)
      else toast("Invitation created after closing. Reopen Invite to revoke the unused link.")
    } finally {
      submit.disabled = name.disabled = role.disabled = false
    }
  }
  const list = el("div", "stack")
  for (const m of room.members.slice(1).filter((m) => !m.revoked)) {
    const revoke = btn(
      "Revoke",
      () => {
        revoke.textContent = "Confirm revoke"
        revoke.onclick = async () => {
          if (await act({ type: "revoke", member: m.id })) row.remove()
        }
      },
      "ghost",
    )
    const row = el(
      "div",
      "row",
      avatar(m),
      el("div", "grow", m.name, el("div", "caption", roleName[m.role])),
      revoke,
    )
    list.append(row)
  }
  modal(
    "Invite to this room",
    paragraph(
      "Links give access to every version. Reviewers can add feedback, resolve threads and set their own decisions. No email is sent.",
    ),
    form,
    list,
  )
}
// Refresh just the roster. Replacing a whole dialog would also discard
// focus and could destroy an unrelated reply or edit in progress.
export function refreshDecisions(room, v) {
  const people = $("decisionRows")
  if (!people || people.dataset.cut !== v.id) return
  people.replaceChildren()
  for (const m of room.members.filter((m) => m.role !== "viewer")) {
    const val = v.decisions.find((d) => d.author === m.id)?.value || "pending"
    people.append(
      el(
        "div",
        "row",
        avatar(m),
        el("span", "grow", m.name + (m.revoked ? " (revoked)" : "")),
        el("span", val, verdict[val]),
      ),
    )
  }
}

export function decisionDialog(room, v, me, act) {
  const people = el("div", "stack")
  people.id = "decisionRows"
  people.dataset.cut = v.id
  const warning = paragraph("Reconnecting. Displayed decisions may be out of date.")
  warning.id = "reviewWarning"
  warning.setAttribute("role", "status")
  warning.hidden = !$("connection").classList.contains("retry")
  const choices = el("div", "stack")
  if (me.role !== "viewer") {
    for (const [value, label] of Object.entries({
      approved: "Approve",
      changes: "Request changes",
      pending: "Clear my decision",
    })) {
      choices.append(
        btn(
          label,
          async () => {
            if ((await act({ type: "decision", value })) && inDialog(choices)) close()
          },
          value === "approved" ? "accent" : "ghost",
        ),
      )
    }
  }
  modal(
    "Review · " + sequence(room, v),
    paragraph(
      "Decisions belong to each reviewer and apply only to this version. They do not lock the cut.",
    ),
    warning,
    people,
    choices,
  )
  refreshDecisions(room, v)
}

export function versionsDialog(room, v, owner, change, upload) {
  const list = el("div", "stack")
  for (const cut of [...room.versions].reverse()) {
    const b = btn(
      "",
      () => {
        close()
        change(cut.id)
      },
      "version ghost",
    )
    b.append(
      el("b", "", sequence(room, cut)),
      el("span", "grow", cut.name, el("small", "", time(cut.duration) + " · " + size(cut.size))),
      ...(cut.id === v.id ? [icon("check")] : []),
    )
    list.append(b)
  }
  if (owner) list.append(btn("Import version", upload, "accent", "plus"))
  modal("Versions", list)
}
export function comparisonDialog(room, v, ref, compare, demo) {
  const list = el("div", "stack")
  if (ref)
    list.append(
      btn(
        "Stop comparing",
        () => {
          close()
          compare()
        },
        "accent",
        "close",
      ),
    )
  for (const cut of room.versions.filter((x) => x !== v)) {
    list.append(
      btn(sequence(room, cut) + " · " + cut.name, () => {
        close()
        compare(cut.id)
      }),
    )
  }
  const details =
    room.versions.length < 2
      ? "Import another cut from Versions to compare."
      : "Pick the reference on the right. It seeks to the active video’s elapsed time, with no audio, and holds its last frame. Playback can lag. There is no frame lock, offset or edit alignment. Notes belong to the left cut."
  modal(
    "Compare versions",
    paragraph(details),
    list,
    ...(demo
      ? [
          paragraph(
            "The demo timing study is the same Orbit footage shown in grayscale. Import another file to compare different footage.",
          ),
        ]
      : []),
  )
}
function inspect(file) {
  return new Promise((resolve, reject) => {
    const probe = el("video")
    const url = URL.createObjectURL(file)
    const timer = setTimeout(() => finish(0), 15000)
    function finish(duration) {
      clearTimeout(timer)
      probe.onloadedmetadata = probe.onerror = null
      probe.removeAttribute("src")
      probe.load()
      URL.revokeObjectURL(url)
      if (Number.isFinite(duration) && duration > 0 && duration <= 43200000) resolve(duration)
      else reject(new Error("Use a playable MP4 or WebM with a known duration up to 12 hours."))
    }
    probe.preload = "metadata"
    probe.onloadedmetadata = () => finish(probe.videoWidth ? Math.round(probe.duration * 1000) : 0)
    probe.onerror = () => finish(0)
    probe.src = url
  })
}
export function uploadDialog(api, demo, receive) {
  const input = el("input")
  input.type = "file"
  input.required = true
  input.accept = "video/webm,video/mp4"
  const label = el("input")
  label.required = true
  label.maxLength = 100
  label.placeholder = "e.g. Motion pass"
  input.onchange = () => {
    label.value = (input.files[0]?.name || "").replace(/\.[^.]+$/, "").slice(0, 100)
  }
  const submit = el("button", "accent", "Import version")
  const message = el("p", "")
  message.setAttribute("role", "status")
  const form = el(
    "form",
    "stack",
    el("label", "", "Video", input),
    el("label", "", "Version name", label),
    message,
    submit,
  )
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (submit.disabled) return
    const file = input.files[0]
    const name = label.value.trim()
    if (
      !name ||
      !file?.size ||
      file.size > api.limit ||
      !["video/webm", "video/mp4"].includes(file.type)
    ) {
      message.textContent = "Check the name, format and file size."
      return
    }
    submit.disabled = input.disabled = label.disabled = true
    setDialogBusy(form, true)
    try {
      message.textContent = "Reading video metadata…"
      const duration = await inspect(file)
      if (!inDialog(form)) return
      message.textContent = "Importing " + size(file.size) + "…"
      const d = await api.upload(file, name, duration)
      if (!inDialog(form)) return
      close()
      receive(d)
    } catch (e) {
      message.textContent = e.message
    } finally {
      submit.disabled = input.disabled = label.disabled = false
      setDialogBusy(form, false)
    }
  }
  modal(
    "Import a version",
    paragraph(
      "Browser-playable MP4 or WebM · " +
        size(api.limit) +
        " maximum. " +
        (demo
          ? "Stored in this browser only. Use synthetic or non-sensitive media."
          : "Shared with every room member. No transcoding."),
    ),
    form,
  )
}
