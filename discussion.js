import {
  $,
  btn,
  el,
  describe,
  tool,
  member,
  ordered,
  stamp,
  icon,
  avatar,
  modal,
  inDialog,
  close,
  paragraph,
  toast,
} from "./ui.js"

export class Discussion {
  constructor(jump, act) {
    this.jump = jump
    this.act = act
    this.filter = "All"
    this.newest = false
    $("searchBtn").onclick = () => {
      const search = $("search")
      search.hidden = !search.hidden
      if (search.hidden) {
        search.value = ""
        this.list()
      } else search.focus()
    }
    $("search").oninput = () => this.list()
    $("sort").onclick = () => {
      this.newest = !this.newest
      $("sort").setAttribute("aria-pressed", String(this.newest))
      describe($("sort"), this.newest ? "Sort by timecode" : "Sort by newest")
      this.list()
    }
  }
  set(room, v, me, selected, focus) {
    this.room = room
    this.me = me
    this.writer = me.role !== "viewer"
    this.v = v
    this.selected = selected
    if (focus) this.reset()
    this.list()
    if (focus) $("threads").querySelector(".selected")?.scrollIntoView({ block: "nearest" })
  }
  reset() {
    this.filter = "All"
    $("search").value = ""
  }
  list() {
    const all = this.v?.threads || []
    const open = all.filter((t) => !t.resolved)
    $("count").textContent = all.length
    $("filters").replaceChildren(
      ...[
        ["All", all.length],
        ["Open", open.length],
        ["Resolved", all.length - open.length],
      ].map(([label, count]) => {
        const b = btn(
          label,
          () => {
            this.filter = label
            this.list()
            $("threads").scrollTop = 0
            $("filters").querySelector('[aria-pressed="true"]').focus()
          },
          "plain",
        )
        b.append(el("span", "", String(count)))
        b.setAttribute("aria-pressed", String(this.filter === label))
        return b
      }),
    )
    const query = $("search").value.trim().toLowerCase()
    let threads = this.v ? ordered(this.v) : []
    if (this.filter !== "All")
      threads = threads.filter((t) => t.resolved === (this.filter === "Resolved"))
    if (query)
      threads = threads.filter((t) =>
        t.posts.some((p) =>
          (member(this.room, p.author).name + " " + p.text).toLowerCase().includes(query),
        ),
      )
    if (this.newest) threads.sort((a, b) => b.posts.at(-1).created - a.posts.at(-1).created)
    const list = $("threads")
    const top = list.scrollTop
    const key = document.activeElement?.dataset.key
    list.replaceChildren(...threads.map((t) => this.thread(t)))
    if (!threads.length)
      list.append(
        el(
          "div",
          "empty",
          icon("chat"),
          el("strong", "", all.length ? "No matching threads" : "No notes yet"),
          paragraph(
            all.length
              ? "Try another filter or search."
              : this.v && this.writer
                ? "Pause the video to leave the first note."
                : "Feedback will appear here.",
          ),
        ),
      )
    list.scrollTop = top
    if (key)
      Array.from(list.querySelectorAll("button"))
        .find((b) => b.dataset.key === key)
        ?.focus({ preventScroll: true })
  }
  thread(t) {
    const selected = t.id === this.selected
    const card = el(
      "article",
      "thread" + (selected ? " selected" : "") + (t.resolved ? " resolved" : ""),
    )
    const head = t.posts[0]
    const seek = btn(stamp(t), () => this.jump(t), "stamp")
    if (t.marks.length) seek.append(icon(t.marks[0].type))
    const row = el("div", "row meta", seek, el("div", "grow"))
    if (this.writer) {
      const resolve = tool(
        t.resolved ? "Reopen thread" : "Resolve thread",
        async (e) => {
          const control = e.currentTarget
          control.disabled = true
          try {
            await this.act({ type: "resolve", thread: t.id, resolved: !t.resolved })
          } finally {
            control.disabled = false
          }
        },
        "checkCircle",
        "plain resolve",
      )
      row.append(resolve)
    } else if (t.resolved) row.append(icon("checkCircle"))
    const text = this.post(t, head)
    card.append(row, text)
    const count = t.posts.length - 1
    if (selected && count) {
      const replies = el("div", "replies")
      for (const p of t.posts.slice(1)) replies.append(this.post(t, p))
      card.append(replies)
    }
    const foot = el("div", "row foot")
    if (count && !selected) {
      foot.append(
        btn(count + " " + (count === 1 ? "reply" : "replies"), () => this.jump(t), "plain", "chat"),
      )
    }
    if (this.writer) foot.append(btn("Reply", () => this.editor(t), "plain", "reply"))
    if (t.resolved)
      foot.append(
        describe(
          el("span", "done", icon("check"), "Resolved"),
          "Resolved by " + member(this.room, t.resolver).name,
        ),
      )
    card.append(foot)
    card.querySelectorAll("button").forEach((b, i) => (b.dataset.key = t.id + "-" + i))
    card.onclick = (e) => {
      if (!e.target.closest("button") && !window.getSelection().toString()) this.jump(t)
    }
    return card
  }
  post(t, p) {
    const author = member(this.room, p.author)
    const date = new Date(p.created)
    const label = describe(
      el("time", "", date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })),
      date.toLocaleString(),
    )
    const row = el("div", "row author", avatar(author), el("strong", "", author.name), label)
    if (p.edit) row.append(el("small", "", "edited"))
    if (this.writer && p.author === this.me.id)
      row.append(tool("Edit your note", () => this.editor(t, p), "edit"))
    return el("div", "post", row, el("p", "", p.text))
  }
  editor(t, p) {
    const field = el("textarea")
    field.required = true
    field.maxLength = 3000
    field.rows = 4
    field.value = p?.text || ""
    field.placeholder = p ? "Edit your note" : "Write a reply…"
    field.setAttribute("aria-label", field.placeholder)
    const submit = el("button", "accent", p ? "Save edit" : "Post reply")
    const form = el("form", "stack", el("blockquote", "", t.posts[0].text), field, submit)
    form.onsubmit = async (e) => {
      e.preventDefault()
      if (submit.disabled) return
      const text = field.value.trim()
      if (!text) {
        toast("Enter a message.")
        return
      }
      submit.disabled = field.readOnly = true
      const data = { type: p ? "edit" : "reply", thread: t.id, text }
      if (p) Object.assign(data, { post: p.id, edit: p.edit })
      try {
        const result = await this.act(data, () => (inDialog(form) ? t.id : undefined))
        if (result && inDialog(form)) close()
      } finally {
        submit.disabled = field.readOnly = false
      }
    }
    modal((p ? "Edit" : "Reply") + " · " + stamp(t), form)
    field.focus()
  }
}
