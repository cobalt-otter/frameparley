import { spawn } from "node:child_process"
import { createServer } from "node:http"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { once } from "node:events"

function waitForServer(child) {
  return new Promise((resolve, reject) => {
    let output = ""
    const timer = setTimeout(() => fail("startup timed out"), 10000)
    function cleanup() {
      clearTimeout(timer)
      child.off("error", onError)
      child.off("exit", onExit)
      child.stdout.off("data", onData)
    }
    function fail(reason) {
      cleanup()
      reject(
        new Error(
          "Could not start ./frameparley (" +
            reason +
            "). Run go build -o frameparley . before npm test.",
        ),
      )
    }
    const onError = (error) => fail(error.code || error.message)
    const onExit = (code, signal) => fail("early exit " + (signal || code))
    const onData = (chunk) => {
      output += chunk.toString()
      const address = output.match(/http:\/\/127\.0\.0\.1:\d+(?=\s)/)
      if (address) {
        cleanup()
        resolve(address[0])
      }
    }
    child.once("error", onError)
    child.once("exit", onExit)
    child.stdout.on("data", onData)
  })
}

export async function service() {
  const path = await mkdtemp(join(tmpdir(), "frameparley-test-"))
  let child, origin
  async function start() {
    const address = origin ? new URL(origin).host : "127.0.0.1:0"
    child = spawn("./frameparley", ["-listen", address, "-data", path, "-max-mib", "3"], {
      stdio: ["ignore", "pipe", "inherit"],
    })
    origin = await waitForServer(child)
  }
  async function stop() {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return
    const done = once(child, "exit")
    child.kill("SIGTERM")
    await done
  }
  async function close() {
    await stop()
    await rm(path, { recursive: true, force: true })
  }
  try {
    await start()
    return {
      origin,
      key: (await readFile(join(path, "create.key"), "utf8")).trim(),
      async restart() {
        await stop()
        await start()
      },
      close,
    }
  } catch (error) {
    await close()
    throw error
  }
}
export async function pages() {
  const types = {
    html: "text/html",
    js: "text/javascript",
    svg: "image/svg+xml",
    css: "text/css",
    webm: "video/webm",
  }
  const server = createServer(async (req, res) => {
    const url = req.url === "/frameparley/" ? req.url + "index.html" : req.url
    if (!/^\/frameparley\/[\w.-]+$/.test(url)) {
      res.writeHead(404)
      res.end()
      return
    }
    try {
      const buffer = await readFile("dist" + url)
      res.writeHead(200, { "Content-Type": types[url.split(".").pop()] || "text/plain" })
      res.end(buffer)
    } catch {
      res.writeHead(404)
      res.end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return {
    url: "http://127.0.0.1:" + server.address().port + "/frameparley/",
    close: () => {
      server.close()
      server.closeAllConnections()
    },
  }
}
