export async function request(path, method = "GET", data, actor, signal) {
  const headers = { "X-FrameParley": "1" }
  if (actor) headers["X-Actor"] = actor
  let body
  if (data instanceof Blob) {
    headers["Content-Type"] = data.type
    body = data
  } else if (data !== undefined) {
    headers["Content-Type"] = "application/json"
    body = JSON.stringify(data)
  }
  const response = await fetch("./api/" + path, {
    method,
    headers,
    body,
    signal,
    redirect: "error",
    credentials: "same-origin",
  })
  if (!response.ok) {
    const msg = await response.text()
    const error = new Error(
      msg.length < 280 ? msg.trim() : "The server could not complete this request.",
    )
    error.status = response.status
    error.sessionLost =
      response.status === 401 || response.headers.get("X-FrameParley-Session") === "changed"
    throw error
  }
  return response.status === 204 ? null : response.json()
}
// The actor check on the server runs before a response reaches the browser.
// Hold a per-room lock through the complete cookie-changing response, so
// an earlier Set-Cookie cannot undo a later sign-in in another tab.
async function changeSession(scope, change) {
  let granted = false
  const unavailable = new Error(
    "Session changes require Web Locks. Use a supported browser with site storage enabled on HTTPS or the server’s loopback address.",
  )
  try {
    if (typeof navigator.locks?.request !== "function") throw unavailable
    return await navigator.locks.request(
      "frameparley:session:" + scope,
      { mode: "exclusive", signal: AbortSignal.timeout(15000) },
      (held) => {
        if (!held) throw unavailable
        granted = true
        return change()
      },
    )
  } catch (error) {
    if (granted) throw error
    if (error?.name === "TimeoutError" || error?.name === "AbortError")
      throw new Error("Another tab is changing this session. Wait for it to finish and try again.")
    throw unavailable
  }
}

// A new room has no ID until the server creates it. Verify lock support
// before creating a session that the browser could not safely sign out of.
export function createRoom(data) {
  return changeSession("create", () => request("rooms", "POST", data))
}

export function remote(id, lock, actor, limit) {
  const root = "rooms/" + id + "/"
  // A tab stays bound to a single room and member, even if another tab
  // replaces the shared cookie before the current long poll completes.
  async function call(path, method, data, signal) {
    const result = await request(root + path, method, data, actor, signal).catch((e) => {
      if (actor && e.sessionLost) lock(e.message, true)
      throw e
    })
    if (result && (result.room?.id !== id || !result.me || (actor && result.me !== actor))) {
      const error = new Error("The room or browser identity changed.")
      if (actor) lock(error.message, true)
      throw error
    }
    return result
  }
  const get = (path, signal) => call(path, "GET", undefined, signal)
  const post = (path, data) => call(path, "POST", data)
  return {
    async open(token) {
      async function enter() {
        limit = (await request("info")).uploadLimit
        const state = token != null ? await post("session", { token }) : await get("state")
        actor = state.me
        return state
      }
      return token != null ? changeSession(id, enter) : enter()
    },
    get limit() {
      return limit
    },
    snapshot: () => get("state", AbortSignal.timeout(10000)),
    action: (data) => post("actions", data),
    leave: () => changeSession(id, () => post("leave", {})),
    upload: (file, name, duration) => post("versions?" + new URLSearchParams({ name, duration }), file),
    media: (v) => "./api/" + root + "media/" + v.id,
    // Each request reauthorizes the cookie. Empty responses are heartbeats.
    async follow(current, update, status, signal) {
      let delay = 0
      while (!signal.aborted) {
        try {
          // On reconnect, read the room immediately instead of waiting for
          // another edit or a 20-second heartbeat.
          const result = await get(delay ? "state" : "state?after=" + current(), signal)
          if (signal.aborted) return
          if (result) update(result)
          status(true)
          delay = 0
        } catch {
          if (signal.aborted) return
          status(false)
          delay = Math.min(10000, delay * 2 || 500)
          await new Promise((r) => setTimeout(r, delay))
        }
      }
    },
  }
}
