import {
  $,
  time,
  parseTime,
  stamp,
  icon,
  el,
  describe,
  tool,
  btn,
  toast,
  modal,
  close,
  ordered,
  sequence,
} from "./ui.js"
import { drawing } from "./marks.js"

const video = $("video"),
  other = $("other")
function displayAnchor(text) {
  const control = $("anchor")
  control.replaceChildren(icon("clock"), text)
  describe(control, text + " · Use current playhead time instead")
}
const percent = (n, total) => (n / total) * 100 + "%"
const clamp = (n, total) => Math.max(0, Math.min(n, total))
// Thumbnails are a browser-only enhancement for short, small cuts.
function filmstrip(src, v) {
  const strip = $("strip")
  strip.replaceChildren()
  if (v.size > 64 * 1024 * 1024 || v.duration > 180000) return () => {}
  const probe = document.createElement("video")
  probe.muted = true
  probe.playsInline = true
  let index = 0
  const count = Math.max(5, Math.min(14, Math.ceil(strip.clientWidth / 86)))
  const sample = () => {
    probe.currentTime = ((index + 0.5) * v.duration) / count / 1000
  }
  function dispose() {
    probe.onseeked = probe.onloadedmetadata = null
    probe.removeAttribute("src")
    probe.load()
  }
  probe.onloadedmetadata = sample
  probe.onseeked = () => {
    if (!probe.videoWidth) return dispose()
    const canvas = el("canvas")
    canvas.width = 160
    canvas.height = 90
    canvas.getContext("2d").drawImage(probe, 0, 0, 160, 90)
    strip.append(canvas)
    if (++index < count) sample()
    else dispose()
  }
  probe.src = src
  return dispose
}

export class Player {
  constructor({ jump, compare, media }) {
    this.jump = jump
    this.media = media
    this.marks = []
    this.writer = true
    this.draw = drawing(
      () => {
        if (!this.writer || !this.v) return false
        if (this.marks.length >= 12) {
          toast("Up to 12 drawings per note.")
          return false
        }
        video.pause()
        if (this.anchor == null) this.anchor = this.ms
        else if (!this.inside(this.anchor, this.end)) this.seek(this.anchor)
        return true
      },
      (m) => {
        if (m === "undo") this.marks.pop()
        else if (m) this.marks.push(m)
        this.showDraft()
      },
      () => this.toggle(),
    )
    $("play").onclick = () => this.toggle()
    $("back").onclick = () => this.step(-100)
    $("forward").onclick = () => this.step(100)
    $("clock").onclick = () => this.goTo()
    $("mute").onclick = () => {
      video.muted = !video.muted
      $("mute").replaceChildren(icon(video.muted ? "muted" : "volume"))
      describe($("mute"), video.muted ? "Unmute" : "Mute")
    }
    $("expand").onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen()
        else await $("workspace").requestFullscreen()
      } catch {
        toast("Full screen is unavailable in this browser.")
      }
    }
    $("speed").onchange = () => {
      video.playbackRate = +$("speed").value
    }
    const scrub = $("scrub")
    scrub.oninput = () => this.seek(+scrub.value)
    scrub.onkeydown = (e) => {
      if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault()
        this.step((e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1000 : 100))
      }
    }
    $("next").onclick = () => this.next()
    $("anchor").onclick = () => {
      this.anchor = this.ms
      this.end = undefined
      this.showDraft()
    }
    $("range").onclick = () => this.setRange(this.end == null ? "in" : "clear")
    $("inNow").onclick = () => this.setRange("in")
    $("outNow").onclick = () => this.setRange("out")
    $("cancelRange").onclick = () => this.setRange("clear")
    for (const field of ["inTime", "outTime"]) $(field).onchange = () => this.commitRange()
    $("comment").oninput = () => {
      video.pause()
      this.anchor ??= this.ms
      this.showDraft()
    }
    $("discard").onclick = () => this.clear()
    video.onloadedmetadata = () => {
      video.playbackRate = +$("speed").value
      this.resize()
      this.seek(this.initial)
    }
    video.onerror = () => {
      if (!video.getAttribute("src")) return
      $("videoError").hidden = false
      $("videoError").textContent =
        "Playback unavailable. Check access and browser codec support, then reload."
    }
    other.onerror = () => {
      if (other.getAttribute("src")) toast("Unable to load the reference video.")
    }
    other.onloadedmetadata = () => this.sync(true)
    $("leftBadge").onclick = $("rightBadge").onclick = compare
    video.onplay = () => {
      this.draw.select(0)
      this.playState()
      this.tick()
    }
    video.onpause = () => {
      this.playState()
      this.sync(true)
      cancelAnimationFrame(this.animation)
    }
    video.onseeked = video.ontimeupdate = () => this.updateTime()
    new ResizeObserver(() => this.resize()).observe($("picture"))
  }
  get ms() {
    return clamp(Math.round(video.currentTime * 1000), this.v?.duration || 0)
  }
  get dirty() {
    return Boolean(this.draw.inProgress || this.marks.length || this.end != null || $("comment").value)
  }
  get note() {
    const start = this.anchor ?? this.ms
    return { start, end: this.end ?? start, marks: this.marks, text: $("comment").value.trim() }
  }
  get draftState() {
    // A pointer or keyboard shape only enters marks on release. Treat it
    // and any partially typed timecodes as unsaved changes until then.
    const fields = this.end == null ? [] : [$("inTime").value, $("outTime").value]
    return JSON.stringify([
      this.anchor,
      this.end,
      this.marks,
      $("comment").value,
      fields,
      this.draw.inProgress,
    ])
  }
  get active() {
    return !video.paused
  }
  playState() {
    $("play").replaceChildren(icon(video.paused ? "play" : "pause"))
    describe($("play"), video.paused ? "Play" : "Pause")
  }
  toggle() {
    if (!this.v) return
    if (video.paused)
      video.play().catch((e) => {
        if (e.name !== "AbortError") toast("Could not play this format.")
      })
    else video.pause()
  }
  tick() {
    cancelAnimationFrame(this.animation)
    this.updateTime()
    if (!video.paused) this.animation = requestAnimationFrame(() => this.tick())
  }
  seek(ms) {
    video.pause()
    const target = clamp(ms, this.v.duration)
    if (!video.readyState) this.initial = target
    else video.currentTime = target / 1000
    this.updateTime()
  }
  step(delta) {
    this.seek(this.ms + delta)
  }
  goTo() {
    const input = el("input")
    input.value = time(this.ms)
    input.setAttribute("aria-label", "Time in minutes:seconds.milliseconds")
    const form = el("form", "stack", input, el("button", "accent", "Seek"))
    form.onsubmit = (e) => {
      e.preventDefault()
      const ms = parseTime(input.value)
      if (!Number.isFinite(ms) || ms > this.v.duration) {
        input.setCustomValidity("Enter a time between 00:00 and " + time(this.v.duration))
        input.reportValidity()
        return
      }
      this.seek(ms)
      close()
    }
    input.oninput = () => input.setCustomValidity("")
    modal("Go to time", form)
    input.select()
  }
  next() {
    const open = ordered(this.v).filter((t) => !t.resolved)
    if (!open.length) {
      toast("All caught up. No open threads.")
      return
    }
    const current = open.findIndex((t) => t.id === this.selected && t.start === this.ms)
    this.jump(
      current >= 0 ? open[(current + 1) % open.length] : open.find((t) => t.start > this.ms) || open[0],
    )
  }
  resize() {
    if (!video.videoWidth) return
    const box = $("picture")
    const scale = Math.min(box.clientWidth / video.videoWidth, box.clientHeight / video.videoHeight)
    $("overlay").style.width = video.videoWidth * scale + "px"
    $("overlay").style.height = video.videoHeight * scale + "px"
    this.paint()
  }
  set(v, writer, selected, start = 0) {
    const changed = v.id !== this.v?.id
    this.writer = writer
    this.v = v
    this.selected = selected
    if (changed) {
      this.dispose?.()
      this.compare()
      this.clear()
      $("videoError").hidden = true
      this.initial = start
      video.classList.toggle("study", v.id === "study")
      video.src = this.media(v)
      $("scrub").max = v.duration
      $("duration").textContent = " / " + time(v.duration)
      this.dispose = filmstrip(video.src, v)
    }
    $("draw").hidden = $("range").hidden = !writer
    this.timeline()
    // A room snapshot updates the drawings, never the draft editor.
    if (changed) this.showDraft()
    else this.paint()
  }
  compare(room, reference) {
    this.ref = reference
    $("reference").hidden = $("leftBadge").hidden = !reference
    $("compare").setAttribute("aria-pressed", String(!!reference))
    if (reference) {
      $("leftBadge").textContent = sequence(room, this.v) + " · Active"
      $("rightBadge").textContent = sequence(room, reference) + " · Reference"
      other.src = this.media(reference)
      other.classList.toggle("study", reference.id === "study")
    } else {
      other.removeAttribute("src")
      other.load()
    }
    this.showDraft()
  }
  sync(force = false) {
    if (!this.ref || !other.readyState) return
    // Scrub a muted reference against the active video's timeline. The final
    // frame holds when the reference is shorter. No second playback clock.
    const target = Math.min(video.currentTime, other.duration)
    if (force || (!other.seeking && Math.abs(other.currentTime - target) > 0.08))
      other.currentTime = target
  }
  stop() {
    video.pause()
    this.dispose?.()
    for (const v of [video, other]) {
      v.removeAttribute("src")
      v.load()
    }
  }
  inside(start, end = start) {
    return this.ms >= start - 5 && this.ms <= (end === start ? start + 380 : end)
  }
  paint() {
    if (!this.v) return
    const active = this.v.threads.filter((t) => this.inside(t.start, t.end) && t.marks.length)
    const draft = this.marks.length && this.inside(this.anchor, this.end)
    const marks = active.flatMap((t) => t.marks)
    if (draft) marks.push(...this.marks)
    this.draw.paint(marks)
  }
  updateTime() {
    if (!this.v) return
    const ms = this.ms
    $("clock").textContent = time(ms)
    $("scrub").value = ms
    $("scrub").setAttribute("aria-valuetext", time(ms))
    $("playhead").style.left = percent(ms, this.v.duration)
    if (this.anchor == null) displayAnchor(time(ms))
    this.sync()
    this.paint()
  }
  timeline() {
    const duration = this.v.duration
    const n = $("timeline").clientWidth > 580 ? 6 : 4
    $("ruler").replaceChildren(
      ...Array.from({ length: n + 1 }, (_, i) =>
        el("span", "", time((duration * i) / n, duration < 6000)),
      ),
    )
    $("markers").replaceChildren(
      ...ordered(this.v).map((t, i) => {
        const mark = describe(
          btn(
            "",
            () => this.jump(t),
            "marker" + (t.resolved ? " resolved" : "") + (t.id === this.selected ? " selected" : ""),
          ),
          "Note " + (i + 1) + " · " + stamp(t),
        )
        mark.style.left = percent(t.start, duration)
        if (t.end > t.start) mark.style.width = percent(t.end - t.start, duration)
        return mark
      }),
    )
  }
  clear() {
    this.anchor = this.end = undefined
    this.marks = []
    $("comment").value = ""
    this.draw.select(0)
    this.showDraft()
  }
  setRange(which) {
    if (!this.writer) return
    video.pause()
    if (which === "clear") {
      this.end = undefined
      if (!this.dirty) this.anchor = undefined
    } else if (which === "in") {
      this.anchor = Math.min(this.v.duration - 1, this.ms)
      if (!(this.end > this.anchor)) this.end = Math.min(this.v.duration, this.anchor + 1000)
    } else {
      this.end = Math.max(1, this.ms)
      if (!(this.anchor < this.end)) this.anchor = Math.max(0, this.end - 1000)
    }
    if (this.end != null) this.writeRange()
    this.showDraft()
  }
  // The fields own partially typed timecodes. Only explicit time changes
  // and successful edits should replace them with formatted values.
  writeRange() {
    $("inTime").value = time(this.anchor)
    $("outTime").value = time(this.end)
  }
  commitRange() {
    if (this.end == null) return true
    const start = parseTime($("inTime").value)
    const end = parseTime($("outTime").value)
    if (!(start >= 0 && end > start && end <= this.v.duration)) {
      toast("Use mm:ss.sss with out after in, within the video.")
      return false
    }
    if (start !== this.anchor || end !== this.end) {
      this.anchor = start
      this.end = end
      this.seek(start)
      this.writeRange()
      this.showDraft()
    }
    return true
  }
  showDraft() {
    if (!this.v) return
    const { start, end, marks } = this.note
    $("discard").hidden = !this.dirty && this.anchor == null
    displayAnchor(stamp({ start, end }))
    $("markCount").textContent = marks.length ? marks.length + " drawn" : ""
    const range = this.end != null
    $("rangeEditor").hidden = $("selection").hidden = !range
    $("range").setAttribute("aria-pressed", String(range))
    if (range) {
      $("selection").style.left = percent(start, this.v.duration)
      $("selection").style.width = percent(end - start, this.v.duration)
    }
    $("tip").textContent = this.ref
      ? "Left is active. Right follows time, muted, and holds its last frame."
      : this.draw.mode !== "pointer"
        ? "Draw on the image or use arrows + Enter. Add a note to save."
        : this.writer
          ? "Draw on a paused frame, or press I and O to mark a range."
          : "Select any note or timeline marker to jump to it."
    this.updateTime()
  }
}
