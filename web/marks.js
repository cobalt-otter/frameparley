import { $, svg, btn, tool, palette, describe, toast } from "./ui.js"

function drawMark(m, w, h) {
  const x = m.x * w,
    y = m.y * h,
    u = m.u * w,
    v = m.v * h
  const color = palette[m.color]
  const group = svg("g", {
    stroke: color,
    fill: "none",
    "stroke-width": 3,
    "stroke-linejoin": "round",
    "stroke-linecap": "round",
  })
  if (m.type === "pin") {
    group.append(
      svg("circle", { cx: x, cy: y, r: 9, fill: color, stroke: "white" }),
      svg("circle", { cx: x, cy: y, r: 2, fill: "white", stroke: "none" }),
    )
  } else if (m.type === "arrow") {
    const a = Math.atan2(v - y, u - x)
    const wing = (r) => [u - 16 * Math.cos(a + r), v - 16 * Math.sin(a + r)].join(" ")
    group.append(
      svg("path", {
        d:
          "M" +
          x +
          " " +
          y +
          "L" +
          u +
          " " +
          v +
          "M" +
          wing(0.52) +
          "L" +
          u +
          " " +
          v +
          "L" +
          wing(-0.52),
      }),
    )
  } else if (m.type === "box") {
    group.append(
      svg("rect", {
        x: Math.min(x, u),
        y: Math.min(y, v),
        width: Math.abs(u - x),
        height: Math.abs(v - y),
        rx: 6,
      }),
    )
  } else {
    group.append(
      svg("ellipse", {
        cx: (x + u) / 2,
        cy: (y + v) / 2,
        rx: Math.abs(u - x) / 2,
        ry: Math.abs(v - y) / 2,
      }),
    )
  }
  return group
}

export function drawing(start, change, toggle) {
  const layer = $("overlay")
  let mode = "pointer",
    color = "orange",
    drag,
    pressedToPlay = false,
    cursor
  const clamp = (n) => Math.min(1, Math.max(0, n))
  const tools = ["pointer", "pin", "arrow", "box", "ellipse"]
  const names = ["Select / play", "Pin", "Arrow", "Rectangle", "Ellipse"]
  const buttons = tools.map((type, i) =>
    tool(names[i] + " (" + (i + 1) + ")", () => select(type), type),
  )
  const cycle = btn("", () => {
    const colors = Object.keys(palette)
    color = colors[(colors.indexOf(color) + 1) % colors.length]
    swatch()
  })
  function swatch() {
    cycle.className = "plain swatch " + color
    describe(cycle, "Drawing color: " + color + ". Change color")
  }
  function select(type) {
    mode = type
    drag = null
    cursor = null
    buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(mode === tools[i])))
    layer.classList.toggle("drawing", type !== "pointer")
    layer.tabIndex = type === "pointer" ? -1 : 0
    if (type !== "pointer") {
      $("video").pause()
      layer.focus({ preventScroll: true })
    }
    change()
  }
  function pos(e) {
    const rect = layer.getBoundingClientRect()
    return { x: clamp((e.clientX - rect.x) / rect.width), y: clamp((e.clientY - rect.y) / rect.height) }
  }
  function begin(p) {
    if (!start()) return
    drag = { ...p, type: mode, u: p.x, v: p.y, color }
    change()
  }
  function move(p) {
    if (!drag) return
    drag.u = p.x
    drag.v = p.y
    change()
  }
  function finish(p) {
    if (!drag) return
    move(p)
    const m = drag
    drag = null
    if (mode === "pin" || (mode === "arrow" ? m.x !== m.u || m.y !== m.v : m.x !== m.u && m.y !== m.v))
      change(m)
    else {
      change()
      toast("Drag across the image to draw a shape.")
    }
  }
  layer.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    // Escape can change tools between pointerdown and the resulting click.
    pressedToPlay = mode === "pointer"
    if (pressedToPlay) return
    cursor = null
    layer.setPointerCapture(e.pointerId)
    begin(pos(e))
  }
  layer.onpointermove = (e) => {
    if (layer.hasPointerCapture(e.pointerId)) move(pos(e))
  }
  layer.onpointerup = (e) => {
    if (layer.hasPointerCapture(e.pointerId)) finish(pos(e))
  }
  layer.onpointercancel = () => {
    pressedToPlay = false
    drag = null
    change()
  }
  layer.onclick = (e) => {
    if (mode === "pointer" && (pressedToPlay || e.detail === 0)) toggle()
    pressedToPlay = false
  }
  layer.onkeydown = (e) => {
    if (mode === "pointer" || (!e.key.startsWith("Arrow") && e.key !== "Enter")) return
    e.stopPropagation()
    e.preventDefault()
    cursor ??= { x: 0.5, y: 0.5 }
    if (e.key === "Enter") {
      if (!drag) begin(cursor)
      else finish(cursor)
      if (mode === "pin") finish(cursor)
    } else {
      const step = e.shiftKey ? 0.05 : 0.01
      cursor.x = clamp(cursor.x + step * ((e.key === "ArrowRight") - (e.key === "ArrowLeft")))
      cursor.y = clamp(cursor.y + step * ((e.key === "ArrowDown") - (e.key === "ArrowUp")))
      move(cursor)
    }
    change()
  }
  swatch()
  $("draw").replaceChildren(
    ...buttons,
    cycle,
    tool("Undo last drawing", () => change("undo"), "undo"),
  )
  buttons[0].setAttribute("aria-pressed", "true")
  return {
    select: (index) => select(tools[index]),
    get mode() {
      return mode
    },
    get inProgress() {
      return Boolean(drag)
    },
    paint(marks) {
      const w = layer.clientWidth,
        h = layer.clientHeight
      if (!w || !h) return
      const nodes = marks.map((m) => drawMark(m, w, h))
      if (drag) nodes.push(drawMark(drag, w, h))
      if (cursor)
        nodes.push(
          svg("circle", { cx: cursor.x * w, cy: cursor.y * h, r: 5, stroke: "white", fill: "#17181c" }),
        )
      layer.replaceChildren(...nodes)
    },
  }
}
