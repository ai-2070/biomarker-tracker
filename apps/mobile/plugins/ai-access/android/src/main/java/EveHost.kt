package io.github.ai2070.aiaccess

import android.app.Activity
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject
import java.io.BufferedInputStream
import java.io.File
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.ZipInputStream

/**
 * Brain's eve fallback on the phone (the user's request, 2026-12-05: fall back to eve when no desktop is
 * connected). eve's built runtime runs with Bun, both shipped in the APK (apps/mobile/scripts/eve-runtime.ts):
 * Bun's Alpine build is started through musl's loader from the app's own library folder, as a child of the
 * app that stops when the app does (eve exits when its stdin closes).
 *
 * Like on the desktop, eve is a thin shell: its rules, tools and every model call come back over a local
 * link (the bridge, here served by this class and answered by the page), so keys and the app's checks stay
 * in one place and eve makes no network calls of its own. Both sides listen on 127.0.0.1 only, with fresh
 * random tokens each start.
 */
class EveHost(private val activity: Activity) {
    private val random = SecureRandom()
    private fun token() = ByteArray(32).also { random.nextBytes(it) }.joinToString("") { "%02x".format(it) }

    @Volatile private var process: Process? = null
    @Volatile var port = 0
        private set
    @Volatile var token = ""
        private set

    // The bridge eve calls back to.
    @Volatile private var bridge: ServerSocket? = null
    private var bridgeToken = ""
    @Volatile var listener: Channel? = null
    private val open = ConcurrentHashMap<String, Socket>()
    private val headed = ConcurrentHashMap.newKeySet<String>()

    /** eve's files, unpacked from the APK when the app's copy changes. */
    private fun unpack(): File {
        val version = activity.assets.open("eve-runtime/version.txt").bufferedReader().use { it.readText().trim() }
        val root = File(activity.filesDir, "eve-runtime")
        val dir = File(root, version)
        if (File(dir, ".ready").exists()) return dir
        root.deleteRecursively()
        dir.mkdirs()
        ZipInputStream(activity.assets.open("eve-runtime/eve.zip")).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                val out = File(dir, entry.name).canonicalFile
                if (!out.path.startsWith(dir.canonicalPath + File.separator)) throw IllegalStateException("eve's files aren't valid.")
                if (entry.isDirectory) out.mkdirs() else {
                    out.parentFile?.mkdirs()
                    out.outputStream().use { zip.copyTo(it) }
                }
            }
        }
        File(dir, ".ready").writeText(version)
        return dir
    }

    private fun freePort(): Int = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }

    /** Asks eve's health address directly (plain HTTP/1.0 to 127.0.0.1). */
    private fun ready(): Boolean = try {
        Socket().use { s ->
            s.connect(InetSocketAddress("127.0.0.1", port), 1000)
            s.soTimeout = 2000
            s.getOutputStream().write("GET /eve/v1/health HTTP/1.0\r\nHost: 127.0.0.1:$port\r\n\r\n".toByteArray(Charsets.US_ASCII))
            s.getInputStream().bufferedReader().readText().contains("\"status\":\"ready\"")
        }
    } catch (_: Exception) {
        false
    }

    /** Starts eve if it isn't running, and waits until it is ready (at most a minute). */
    @Synchronized
    fun start() {
        process?.let { if (it.isAlive && ready()) return }
        process?.destroy()
        val libs = File(activity.applicationInfo.nativeLibraryDir)
        val loader = File(libs, "libbtmusl.so")
        if (!loader.exists()) throw IllegalStateException("eve isn't included in this build of the app.")
        val dir = unpack()
        val data = File(activity.filesDir, "eve-data").apply { mkdirs() }
        val log = File(activity.filesDir, "eve.log")
        val bridgePort = startBridge()
        port = freePort()
        token = token()
        // --no-install: otherwise Bun tries npm for a missing optional package (eve 1.10: `long`) and, with no
        // DNS settings for it, waits 30 s for the lookup to time out before eve starts.
        val builder = ProcessBuilder(loader.path, "--library-path", libs.path, File(libs, "libbtbun.so").path, "--no-install", File(dir, ".output/launch.mjs").path)
            .directory(data)
            .redirectErrorStream(true)
            .redirectOutput(log)
        builder.environment().apply {
            put("HOME", activity.filesDir.path)
            put("TMPDIR", activity.cacheDir.path)
            put("NODE_ENV", "production")
            // No telemetry (CLAUDE.md).
            put("EVE_TELEMETRY_DISABLED", "1")
            put("DO_NOT_TRACK", "1")
            put("HOST", "127.0.0.1")
            put("NITRO_HOST", "127.0.0.1")
            put("PORT", port.toString())
            put("NITRO_PORT", port.toString())
            put("WORKFLOW_LOCAL_BASE_URL", "http://127.0.0.1:$port")
            put("WORKFLOW_INLINE_OWNERSHIP", "0")
            put("BT_EVE_TOKEN", token)
            put("BT_EVE_BRIDGE_URL", "http://127.0.0.1:$bridgePort")
            put("BT_EVE_BRIDGE_TOKEN", bridgeToken)
        }
        val started = builder.start()
        // eve stops when this pipe closes, also if the app is killed: keep it open, write nothing.
        process = started
        val deadline = System.currentTimeMillis() + 60_000
        while (System.currentTimeMillis() < deadline) {
            if (!started.isAlive) {
                val tail = log.takeIf { it.exists() }?.readText()?.takeLast(400)?.trim().orEmpty()
                throw IllegalStateException("eve stopped while starting.${if (tail.isNotEmpty()) " $tail" else ""}")
            }
            if (ready()) return
            Thread.sleep(150)
        }
        started.destroy()
        process = null
        throw IllegalStateException("eve didn't start in time.")
    }

    fun stop() {
        process?.destroy()
        process = null
        port = 0
    }

    // Bridge

    private fun startBridge(): Int {
        bridge?.let { if (!it.isClosed) return it.localPort }
        val server = ServerSocket(0, 16, InetAddress.getByName("127.0.0.1"))
        bridge = server
        bridgeToken = token()
        Thread {
            while (!server.isClosed) {
                val socket = try {
                    server.accept()
                } catch (_: Exception) {
                    break
                }
                Thread { serve(socket) }.start()
            }
        }.start()
        return server.localPort
    }

    private fun line(input: InputStream): String {
        val out = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0 || c == '\n'.code) break
            if (c != '\r'.code) out.append(c.toChar())
            if (out.length > 16_384) throw IllegalStateException("Header too long.")
        }
        return out.toString()
    }

    private fun plain(socket: Socket, status: Int, message: String) {
        val body = JSObject().put("error", message).toString().toByteArray(Charsets.UTF_8)
        socket.getOutputStream().write(
            "HTTP/1.1 $status Error\r\nContent-Type: application/json\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII) + body,
        )
        socket.close()
    }

    private fun sameToken(supplied: String): Boolean =
        MessageDigest.isEqual(supplied.toByteArray(Charsets.UTF_8), "Bearer $bridgeToken".toByteArray(Charsets.UTF_8))

    /** One request from eve: checked here, answered by the page (`reply`). */
    private fun serve(socket: Socket) {
        try {
            socket.soTimeout = 30_000
            val input = BufferedInputStream(socket.getInputStream())
            val request = line(input).split(" ")
            val headers = HashMap<String, String>()
            while (true) {
                val h = line(input)
                if (h.isEmpty()) break
                val i = h.indexOf(':')
                if (i > 0) headers[h.substring(0, i).trim().lowercase()] = h.substring(i + 1).trim()
            }
            val method = request.getOrElse(0) { "" }
            val path = request.getOrElse(1) { "" }
            if (method != "POST" || !sameToken(headers["authorization"] ?: "")) return plain(socket, 403, "Not allowed.")
            val length = headers["content-length"]?.toIntOrNull() ?: return plain(socket, 411, "Send a length.")
            if (length > 48 * 1024 * 1024) return plain(socket, 413, "Too large.")
            val body = ByteArray(length)
            var read = 0
            while (read < length) {
                val n = input.read(body, read, length - read)
                if (n < 0) break
                read += n
            }
            val to = listener ?: return plain(socket, 503, "Brain isn't ready.")
            val id = UUID.randomUUID().toString()
            socket.soTimeout = 0
            open[id] = socket
            to.send(JSObject().put("id", id).put("path", path).put("body", String(body, 0, read, Charsets.UTF_8)))
        } catch (_: Exception) {
            try {
                socket.close()
            } catch (_: Exception) {
            }
        }
    }

    /** The page's answer to one bridge request: the status first, then text, then the end. False when eve hung up. */
    fun reply(id: String, status: Int, contentType: String, text: String?, end: Boolean): Boolean {
        val socket = open[id] ?: return false
        return try {
            val out = socket.getOutputStream()
            if (headed.add(id)) out.write("HTTP/1.1 $status OK\r\nContent-Type: $contentType\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n".toByteArray(Charsets.US_ASCII))
            if (!text.isNullOrEmpty()) out.write(text.toByteArray(Charsets.UTF_8))
            out.flush()
            if (end) close(id)
            true
        } catch (_: Exception) {
            close(id)
            false
        }
    }

    private fun close(id: String) {
        headed.remove(id)
        open.remove(id)?.let {
            try {
                it.close()
            } catch (_: Exception) {
            }
        }
    }
}
