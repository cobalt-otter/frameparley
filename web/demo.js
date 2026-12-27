// Standalone sandbox. There is no network API and the example cast is fictional.
const me = "you"
const key = "room"
const point = (type, x, y, u = 0, v = 0, color = "orange") => ({ type, x, y, u, v, color })
const uid = () => crypto.randomUUID()

function seed() {
  const t = Date.now()
  const members = [
    { id: me, name: "You", role: "owner" },
    { id: "ma", name: "Maya Chen", role: "reviewer" },
    { id: "jo", name: "Jon Bell", role: "reviewer" },
    { id: "sa", name: "Sam Rivera", role: "reviewer" },
  ]
  let i = 0
  const post = (author, text) => ({ id: uid(), author, text, edit: 0, created: t - (16 - i++) * 60000 })
  const thread = (start, end, marks, posts, resolved = false) => ({
    id: uid(),
    start,
    end,
    marks,
    posts,
    resolved,
    resolver: resolved ? "jo" : "",
  })
  const cut = (id, name, threads) => ({
    id,
    name,
    threads,
    created: t - 3600000,
    duration: 12000,
    size: 1874614,
    mime: "video/webm",
    decisions: [],
  })
  const v1 = cut("study", "Timing study", [
    thread(1200, 2200, [], [post("sa", "Try a warmer palette for the final pass.")], true),
  ])
  v1.decisions.push({ author: "ma", value: "changes", created: t - 3500000 })
  const v2 = cut("orbit", "Color pass", [
    thread(
      780,
      780,
      [point("pin", 0.237, 0.209, 0, 0, "blue")],
      [post("jo", "The logo reads well at this size. Let’s keep it here.")],
      true,
    ),
    thread(
      3230,
      3810,
      [point("box", 0.618, 0.362, 0.791, 0.5)],
      [
        post("ma", "Hold on the revenue tooltip a beat longer so the number has time to land."),
        post("jo", "Half a second should do it. I’ll trim the exit."),
      ],
    ),
    thread(
      6440,
      6440,
      [point("arrow", 0.665, 0.11, 0.758, 0.213, "mint")],
      [post("sa", "Can the date picker ease in a little more gently?")],
    ),
    thread(
      8510,
      9750,
      [point("ellipse", 0.68, 0.26, 0.84, 0.45, "blue")],
      [post("jo", "The extra contrast on the plan badges works nicely.")],
      true,
    ),
    thread(
      11000,
      11000,
      [],
      [post("ma", "Leave a little room for the end card before we cut to black.")],
    ),
  ])
  v2.decisions.push({ author: "sa", value: "approved", created: t - 35000 })
  return { id: uid(), revision: 1, name: "Orbit walkthrough", members, versions: [v1, v2] }
}

function apply(room, a) {
  const v = room.versions.find((v) => v.id === a.version)
  if (!v) throw new Error("Demo changed. Refresh to continue.")
  const thread = v.threads.find((t) => t.id === a.thread)
  const post = { id: uid(), author: me, text: a.text, created: Date.now(), edit: 0 }
  if (a.type === "note") {
    if (a.start < 0 || a.end < a.start || a.end > v.duration || !a.text)
      throw new Error("Check the time range and note.")
    const id = uid()
    v.threads.push({
      id,
      start: a.start,
      end: a.end,
      posts: [post],
      marks: a.marks,
      resolved: false,
      resolver: "",
    })
    return id
  }
  if (a.type === "decision") {
    v.decisions = v.decisions.filter((d) => d.author !== me)
    v.decisions.push({ author: me, value: a.value, created: Date.now() })
  } else if (a.type === "reply") thread.posts.push(post)
  else if (a.type === "resolve") {
    thread.resolved = a.resolved
    thread.resolver = a.resolved ? me : ""
  } else if (a.type === "edit") {
    const p = thread.posts.find((p) => p.id === a.post && p.author === me)
    if (!p || p.edit !== a.edit) throw new Error("This note changed. Refresh before editing.")
    p.text = a.text
    p.edit++
  } else throw new Error("Unknown demo action.")
}

export function sandbox() {
  let db, roomId
  const limit = 64 * 1024 * 1024
  const urls = new Map()
  function transact(change) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction("review", "readwrite")
      const store = tx.objectStore("review")
      const req = store.get(key)
      let result
      const blobs = new Map()
      req.onsuccess = () => {
        try {
          const room = req.result || seed()
          if (roomId && room.id !== roomId)
            throw new Error("The demo was reset in another tab. Refresh before continuing.")
          const id = change?.(room, store)
          if (change) room.revision++
          if (!req.result || change) store.put(room, key)
          // Read newly discovered media in the same transaction as its
          // metadata. Imported cuts must never borrow the sample video.
          for (const cut of room.versions) {
            if (urls.has(cut.id)) continue
            const media = store.get(cut.id)
            media.onsuccess = () => {
              const blob = media.result
              if (!(blob instanceof Blob) || blob.size !== cut.size) {
                reject(new Error("Missing demo video. Reset the demo or clear its site data."))
                tx.abort()
                return
              }
              blobs.set(cut.id, blob)
            }
          }
          result = { room, me, id }
        } catch (e) {
          reject(e)
          tx.abort()
        }
      }
      tx.oncomplete = () => {
        for (const [id, blob] of blobs) {
          if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob))
        }
        roomId = result.room.id
        resolve(result)
      }
      tx.onabort = () =>
        reject(new Error("Demo storage unavailable. Check browser storage permissions and space."))
    })
  }
  return {
    limit,
    async open() {
      db = await new Promise((resolve, reject) => {
        const r = indexedDB.open("frameparley-orbit-v1", 1)
        r.onupgradeneeded = () => r.result.createObjectStore("review")
        r.onsuccess = () => resolve(r.result)
        r.onerror = () => reject(r.error)
      })
      if ("serviceWorker" in navigator) navigator.serviceWorker.register("./worker.js").catch(() => {})
      const response = await fetch("./orbit.webm")
      if (!response.ok) throw new Error("Orbit demo video unavailable.")
      const sample = await response.blob()
      urls.set("study", URL.createObjectURL(sample))
      urls.set("orbit", urls.get("study"))
      return transact()
    },
    snapshot: () => transact(),
    action: (a) => transact((room) => apply(room, a)),
    upload(file, name, duration) {
      const id = uid()
      return transact((room, store) => {
        if (room.versions.length >= 12) throw new Error("Demo full. Reset to import more.")
        store.put(file, id)
        room.versions.push({
          id,
          name,
          duration,
          mime: file.type,
          size: file.size,
          created: Date.now(),
          decisions: [],
          threads: [],
        })
        return id
      })
    },
    media: (v) => urls.get(v.id),
    async reset() {
      await transact((room, store) => {
        store.clear()
        Object.assign(room, seed())
      })
      location.reload()
    },
  }
}
