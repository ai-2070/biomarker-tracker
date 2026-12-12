package io.github.ai2070.aiaccess

import android.app.Activity
import android.net.ConnectivityManager
import app.tauri.plugin.Channel
import app.tauri.plugin.JSObject
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import org.json.JSONObject

/**
 * The research servers (MCP) on the phone (the user's request, 2026-12-06): the same pinned npm packages
 * the desktop starts with npx, installed with Bun into the app's own storage the first time each is switched
 * on (install scripts off), and run through musl's loader like eve. Each server talks MCP over its
 * stdin and stdout; the page is the client (apps/web/src/app/phoneBrain/mcp.ts).
 *
 * Bun and its libraries find each other through the loader (EveHost.kt explains why). musl reads
 * ./resolv.conf (the loader is changed to, see scripts/eve-runtime.ts), so each server's folder gets the
 * phone's own DNS servers before it installs or starts.
 */
class McpHost(private val activity: Activity) {
    private val running = ConcurrentHashMap<String, Process>()

    private fun libs() = File(activity.applicationInfo.nativeLibraryDir)
    private fun bun(vararg args: String): List<String> {
        val libs = libs()
        val loader = File(libs, "libbtmusl.so")
        if (!loader.exists()) throw IllegalStateException("Research servers aren't included in this build of the app.")
        return listOf(loader.path, "--library-path", libs.path, File(libs, "libbtbun.so").path, *args)
    }

    fun dir(id: String) = File(activity.filesDir, "mcp/$id")

    /** The phone's DNS servers for the active network, where musl looks for them (./resolv.conf). */
    private fun writeResolv(dir: File) {
        val cm = activity.getSystemService(ConnectivityManager::class.java)
        val servers = cm?.getLinkProperties(cm.activeNetwork)?.dnsServers.orEmpty().mapNotNull { it.hostAddress?.substringBefore('%') }
        if (servers.isEmpty()) throw IllegalStateException("No internet connection: the research server can't be reached.")
        File(dir, "resolv.conf").writeText(servers.joinToString("") { "nameserver $it\n" })
    }

    private fun environment(builder: ProcessBuilder, extra: Map<String, String>) {
        builder.environment().apply {
            // A small environment, like the desktop's: nothing else the app has reaches a third-party server.
            val path = get("PATH")
            clear()
            path?.let { put("PATH", it) }
            put("HOME", activity.filesDir.path)
            put("TMPDIR", activity.cacheDir.path)
            put("DO_NOT_TRACK", "1")
            putAll(extra)
        }
    }

    private fun run(dir: File, timeoutMinutes: Long, vararg args: String) {
        val log = File(dir, "install.log")
        val builder = ProcessBuilder(bun(*args)).directory(dir).redirectErrorStream(true).redirectOutput(log)
        environment(builder, emptyMap())
        val p = builder.start()
        if (!p.waitFor(timeoutMinutes, TimeUnit.MINUTES)) {
            p.destroy()
            throw IllegalStateException("Installing took too long.")
        }
        if (p.exitValue() != 0) throw IllegalStateException("Couldn't install it: ${log.readText().trim().takeLast(300)}")
    }

    /** Installs the pinned package once (again when the version changes). */
    @Synchronized
    private fun install(id: String, pkg: String, version: String, onStatus: (String) -> Unit) {
        val dir = dir(id)
        val marker = File(dir, ".installed")
        if (marker.exists() && marker.readText() == "$pkg@$version") return
        onStatus("Installing (first use)…")
        dir.mkdirs()
        writeResolv(dir)
        File(dir, "package.json").writeText(
            JSONObject().put("name", "bt-mcp-$id").put("private", true).put("dependencies", JSONObject().put(pkg, version)).toString(),
        )
        run(dir, 5, "install", "--ignore-scripts", "--no-progress")
        // sharp (images) can't tell which C library Android uses; its WebAssembly build needs none (tested 2026-12-06).
        val sharp = File(dir, "node_modules/sharp/package.json")
        if (sharp.exists() && !File(dir, "node_modules/@img/sharp-wasm32").exists()) {
            run(dir, 5, "add", "--ignore-scripts", "--no-progress", "@img/sharp-wasm32@${JSONObject(sharp.readText()).getString("version")}")
        }
        marker.writeText("$pkg@$version")
    }

    /** The package's program: its first bin, else its main file. */
    private fun entry(id: String, pkg: String): File {
        val root = File(dir(id), "node_modules/$pkg")
        val meta = JSONObject(File(root, "package.json").readText())
        val bin = meta.opt("bin")
        val path = when (bin) {
            is String -> bin
            is JSONObject -> bin.keys().asSequence().firstOrNull()?.let { bin.getString(it) }
            else -> null
        } ?: meta.optString("main", "index.js")
        return File(root, path)
    }

    /**
     * Installs (if needed) and starts a server; its stdout lines and its end arrive on [channel]. The server
     * gets [env] (the preset's settings and the person's keys for it) and nothing else of the app's.
     */
    fun start(id: String, pkg: String, version: String, env: Map<String, String>, channel: Channel) {
        stop(id)
        try {
            install(id, pkg, version) { channel.send(JSObject().put("type", "status").put("text", it)) }
            val dir = dir(id)
            writeResolv(dir)
            val stderr = File(dir, "stderr.log")
            val builder = ProcessBuilder(bun("--no-install", entry(id, pkg).path)).directory(dir).redirectError(stderr)
            environment(builder, env)
            val p = builder.start()
            running[id] = p
            Thread {
                try {
                    p.inputStream.bufferedReader().forEachLine { line ->
                        if (line.isNotBlank()) channel.send(JSObject().put("type", "message").put("line", line))
                    }
                } catch (_: Exception) {
                }
                val code = try {
                    p.waitFor()
                } catch (_: Exception) {
                    -1
                }
                if (running[id] === p) running.remove(id)
                val tail = stderr.takeIf { it.exists() }?.readText()?.trim()?.takeLast(300).orEmpty()
                channel.send(JSObject().put("type", "exit").put("code", code).put("error", tail))
            }.start()
        } catch (e: Exception) {
            channel.send(JSObject().put("type", "exit").put("code", -1).put("error", e.message ?: "It couldn't start."))
        }
    }

    /** One JSON-RPC message to the server. False when it isn't running. */
    fun send(id: String, line: String): Boolean {
        val p = running[id] ?: return false
        return try {
            p.outputStream.write((line + "\n").toByteArray(Charsets.UTF_8))
            p.outputStream.flush()
            true
        } catch (_: Exception) {
            false
        }
    }

    fun stop(id: String) {
        running.remove(id)?.destroy()
    }

    /** Stops the server and deletes its installed files. */
    fun remove(id: String) {
        stop(id)
        dir(id).deleteRecursively()
    }
}
