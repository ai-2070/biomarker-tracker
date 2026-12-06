package io.github.ai2070.aiaccess

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Channel
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URI
import java.net.URL
import java.net.URLDecoder
import java.net.URLEncoder
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Brain's model access in the Android app (the user's request, 2026-12-05: use Brain on the phone without a
 * computer, with an API key or by signing in to OpenRouter).
 *
 * - Keys are encrypted with a key that never leaves the Android keystore, and are never given back to the page.
 * - Requests go only to the AI providers' own addresses (with the key added here) and to the public research
 *   and model-list addresses CLAUDE.md allows. Redirects are not followed, so a key can't leak elsewhere.
 * - OpenRouter requests always carry zero-retention routing, whatever the page sent.
 * - OpenRouter sign-in uses its PKCE flow with a callback to this app on 127.0.0.1, so the key comes straight here.
 */

@InvokeArg
class KeyArgs {
    lateinit var provider: String
    var key: String? = null
}

@InvokeArg
class RequestArgs {
    lateinit var id: String
    lateinit var target: String
    lateinit var url: String
    var method: String = "GET"
    var headers: Map<String, String> = emptyMap()
    var body: String? = null
    lateinit var onEvent: Channel
}

@InvokeArg
class CancelArgs {
    lateinit var id: String
}

@InvokeArg
class McpStartArgs {
    lateinit var id: String
    lateinit var pkg: String
    lateinit var version: String
    var env: Map<String, String> = emptyMap()
    lateinit var onMessage: Channel
}

@InvokeArg
class McpSendArgs {
    lateinit var id: String
    lateinit var line: String
}

@InvokeArg
class McpIdArgs {
    lateinit var id: String
}

@InvokeArg
class McpSecretArgs {
    lateinit var id: String
    lateinit var name: String
    var value: String? = null
}

@InvokeArg
class BridgeListenArgs {
    lateinit var onRequest: Channel
}

@InvokeArg
class BridgeReplyArgs {
    lateinit var id: String
    var status: Int = 200
    var contentType: String = "application/json"
    var text: String? = null
    var end: Boolean = false
}

/** The providers a key can be saved for, and the only address each one's requests may go to. */
private val PROVIDERS = mapOf(
    "anthropic" to "https://api.anthropic.com/v1/",
    "openai" to "https://api.openai.com/v1/",
    "mistral" to "https://api.mistral.ai/v1/",
    "openrouter" to "https://openrouter.ai/api/v1/",
)

/** Public addresses, sent without a key: OpenRouter's model lists and the research sources Brain searches. */
private val PUBLIC = listOf(
    "https://openrouter.ai/api/v1/models",
    "https://openrouter.ai/api/v1/endpoints/zdr",
    "https://www.ebi.ac.uk/europepmc/webservices/rest/",
    "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/",
)

/** Headers the page may not set: the key is added here, and nothing identifies the page or the person. */
private val DROPPED = setOf("authorization", "x-api-key", "cookie", "origin", "referer", "host", "content-length", "connection", "accept-encoding")

private const val KEYSTORE_ALIAS = "biomarker-tracker-ai-keys"

private const val SIGNED_IN_PAGE =
    "<!doctype html><meta charset=utf-8><meta name=viewport content=\"width=device-width\"><title>Signed in</title>" +
        "<body style=\"font:18px system-ui;margin:2rem;line-height:1.5\"><h1 style=\"font-size:1.4rem\">Signed in to OpenRouter</h1>" +
        "<p>Go back to Biomarker Tracker to ask Brain. You can close this tab.</p>"

@TauriPlugin
class AiAccessPlugin(private val activity: Activity) : Plugin(activity) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val open = ConcurrentHashMap<String, HttpURLConnection>()
    private val cancelled = ConcurrentHashMap.newKeySet<String>()
    @Volatile private var signIn: ServerSocket? = null
    private val eve by lazy { EveHost(activity) }
    private val mcp by lazy { McpHost(activity) }

    private val prefs by lazy { activity.getSharedPreferences("biomarker-tracker-ai-keys", Context.MODE_PRIVATE) }

    // Keys

    private fun secret(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(KEYSTORE_ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(KEYSTORE_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    private fun writeKey(provider: String, key: String) {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, secret())
        val sealed = cipher.iv + cipher.doFinal(key.toByteArray(Charsets.UTF_8))
        prefs.edit().putString(provider, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
    }

    /** The saved key, or null (none saved, or it can't be opened, e.g. restored onto another phone). */
    private fun readKey(provider: String): String? {
        val stored = prefs.getString(provider, null) ?: return null
        return try {
            val raw = Base64.decode(stored, Base64.NO_WRAP)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, raw, 0, 12))
            String(cipher.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    @Command
    fun keys(invoke: Invoke) {
        scope.launch {
            val saved = PROVIDERS.keys.filter { readKey(it) != null }
            invoke.resolve(JSObject().put("providers", JSArray(saved)))
        }
    }

    @Command
    fun setKey(invoke: Invoke) {
        val args = invoke.parseArgs(KeyArgs::class.java)
        if (args.provider !in PROVIDERS) return invoke.reject("Keys can only be saved for Anthropic, OpenAI, Mistral or OpenRouter.")
        val key = args.key?.trim()
        scope.launch {
            try {
                if (key.isNullOrEmpty()) prefs.edit().remove(args.provider).apply()
                else if (key.length > 1000 || key.any { it.isWhitespace() }) return@launch invoke.reject("That doesn't look like a key.")
                else writeKey(args.provider, key)
                invoke.resolve(JSObject().put("ok", true))
            } catch (e: Exception) {
                invoke.reject("The key couldn't be saved on this phone.")
            }
        }
    }

    // Requests

    /** The request's target, if its address is allowed for it: the provider's own address, or a public one. */
    private fun allowed(target: String, url: String): Boolean {
        val uri = try {
            URI(url).normalize()
        } catch (_: Exception) {
            return false
        }
        // eve on this phone: only the running eve's own address (its token is added here).
        if (target == "eve") return eve.port > 0 && uri.rawUserInfo == null && uri.toString().startsWith("http://127.0.0.1:${eve.port}/")
        if (uri.scheme != "https" || uri.rawUserInfo != null || uri.port != -1) return false
        val clean = uri.toString()
        return when (target) {
            in PROVIDERS -> clean.startsWith(PROVIDERS.getValue(target))
            "public" -> PUBLIC.any { clean.startsWith(it) }
            else -> false
        }
    }

    /** OpenRouter: zero-retention routing on every request body, whatever the page sent (CLAUDE.md). */
    private fun withZdr(body: String): String {
        val json = JSONObject(body)
        val provider = json.optJSONObject("provider") ?: JSONObject()
        provider.put("zdr", true)
        provider.put("data_collection", "deny")
        json.put("provider", provider)
        return json.toString()
    }

    @Command
    fun request(invoke: Invoke) {
        val a = invoke.parseArgs(RequestArgs::class.java)
        if (!allowed(a.target, a.url)) return invoke.reject("The app doesn't send requests to that address.")
        val method = a.method.uppercase()
        if (method != "GET" && method != "POST" && !(a.target == "eve" && method == "DELETE")) return invoke.reject("Only GET and POST requests are sent.")
        invoke.resolve(JSObject().put("ok", true))
        scope.launch { send(a, method) }
    }

    private fun send(a: RequestArgs, method: String) {
        var conn: HttpURLConnection? = null
        try {
            val key = if (a.target in PROVIDERS) readKey(a.target) ?: throw IllegalStateException("No key is saved for this provider. Add one in Settings → AI models.") else null
            var body = a.body
            if (a.target == "openrouter" && method == "POST") body = withZdr(body ?: throw IllegalArgumentException("Not sent: the request has no body."))
            conn = (URL(a.url).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                instanceFollowRedirects = false
                connectTimeout = 30_000
                readTimeout = 600_000
                useCaches = false
                for ((name, value) in a.headers) if (name.lowercase() !in DROPPED) setRequestProperty(name, value)
                when {
                    a.target == "eve" -> setRequestProperty("Authorization", "Bearer ${eve.token}")
                    key == null -> {}
                    a.target == "anthropic" -> setRequestProperty("x-api-key", key)
                    else -> setRequestProperty("Authorization", "Bearer $key")
                }
            }
            open[a.id] = conn
            if (cancelled.remove(a.id)) throw InterruptedException()
            if (body != null && method == "POST") {
                conn.doOutput = true
                conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val status = conn.responseCode
            val headers = JSObject()
            for ((name, values) in conn.headerFields) if (name != null && values.isNotEmpty()) headers.put(name.lowercase(), values.joinToString(", "))
            a.onEvent.send(JSObject().put("type", "head").put("status", status).put("headers", headers))
            (if (status >= 400) conn.errorStream else conn.inputStream)?.use { stream ->
                val buffer = ByteArray(16 * 1024)
                while (true) {
                    val n = stream.read(buffer)
                    if (n < 0) break
                    if (n > 0) a.onEvent.send(JSObject().put("type", "data").put("data", Base64.encodeToString(buffer, 0, n, Base64.NO_WRAP)))
                }
            }
            a.onEvent.send(JSObject().put("type", "end"))
        } catch (e: Exception) {
            val stopped = e is InterruptedException || cancelled.remove(a.id)
            a.onEvent.send(JSObject().put("type", "error").put("message", if (stopped) "Stopped." else e.message ?: "The request failed."))
        } finally {
            open.remove(a.id)
            conn?.disconnect()
        }
    }

    @Command
    fun cancel(invoke: Invoke) {
        val id = invoke.parseArgs(CancelArgs::class.java).id
        cancelled.add(id)
        open.remove(id)?.let { conn -> scope.launch { conn.disconnect() } }
        invoke.resolve(JSObject().put("ok", true))
    }

    // eve on the phone (EveHost.kt)

    /** Starts eve (if it isn't running) and says on which port; the page then reaches it through `request` with target "eve". */
    @Command
    fun startEve(invoke: Invoke) {
        scope.launch {
            try {
                eve.start()
                invoke.resolve(JSObject().put("port", eve.port))
            } catch (e: Exception) {
                invoke.reject(e.message ?: "eve couldn't start on this phone.")
            }
        }
    }

    @Command
    fun stopEve(invoke: Invoke) {
        eve.stop()
        invoke.resolve(JSObject().put("ok", true))
    }

    /** The page answers eve's calls to the bridge: each one arrives on this channel. */
    @Command
    fun bridgeListen(invoke: Invoke) {
        eve.listener = invoke.parseArgs(BridgeListenArgs::class.java).onRequest
        invoke.resolve(JSObject().put("ok", true))
    }

    @Command
    fun bridgeReply(invoke: Invoke) {
        val a = invoke.parseArgs(BridgeReplyArgs::class.java)
        scope.launch {
            if (eve.reply(a.id, a.status, a.contentType, a.text, a.end)) invoke.resolve(JSObject().put("ok", true)) else invoke.reject("eve stopped listening.")
        }
    }

    // Research servers (McpHost.kt)

    private val serverId = Regex("^[a-z0-9][a-z0-9-]{0,59}$")
    private val npmName = Regex("^(@[a-z0-9][a-z0-9._-]*/)?[a-z0-9][a-z0-9._-]*$")
    private val npmVersion = Regex("^[0-9]+\\.[0-9]+\\.[0-9]+[0-9A-Za-z.+-]*$")
    private val envName = Regex("^[A-Za-z_][A-Za-z0-9_]*$")
    private fun secretKey(id: String, name: String) = "mcp:$id:$name"

    /** Installs (first time) and starts one research server; its messages and its end arrive on onMessage. */
    @Command
    fun mcpStart(invoke: Invoke) {
        val a = invoke.parseArgs(McpStartArgs::class.java)
        if (!serverId.matches(a.id) || !npmName.matches(a.pkg) || !npmVersion.matches(a.version)) return invoke.reject("Not a research server the app knows.")
        if (a.env.keys.any { !envName.matches(it) }) return invoke.reject("A setting name isn't valid.")
        invoke.resolve(JSObject().put("ok", true))
        scope.launch {
            // The person's keys for this server (saved with mcpSetSecret), added here.
            val secrets = prefs.all.keys.filter { it.startsWith("mcp:${a.id}:") }.mapNotNull { k -> readKey(k)?.let { k.substringAfterLast(':') to it } }.toMap()
            mcp.start(a.id, a.pkg, a.version, a.env + secrets, a.onMessage)
        }
    }

    @Command
    fun mcpSend(invoke: Invoke) {
        val a = invoke.parseArgs(McpSendArgs::class.java)
        scope.launch { if (mcp.send(a.id, a.line)) invoke.resolve(JSObject().put("ok", true)) else invoke.reject("The research server isn't running.") }
    }

    @Command
    fun mcpStop(invoke: Invoke) {
        mcp.stop(invoke.parseArgs(McpIdArgs::class.java).id)
        invoke.resolve(JSObject().put("ok", true))
    }

    /** Stops a server, deletes its installed files and its keys. */
    @Command
    fun mcpRemove(invoke: Invoke) {
        val id = invoke.parseArgs(McpIdArgs::class.java).id
        if (!serverId.matches(id)) return invoke.reject("Not a research server the app knows.")
        scope.launch {
            mcp.remove(id)
            prefs.edit().apply { prefs.all.keys.filter { it.startsWith("mcp:$id:") }.forEach { remove(it) } }.apply()
            invoke.resolve(JSObject().put("ok", true))
        }
    }

    /** Saves (or with no value, forgets) a key for one research server, in the keystore like the AI keys. */
    @Command
    fun mcpSetSecret(invoke: Invoke) {
        val a = invoke.parseArgs(McpSecretArgs::class.java)
        if (!serverId.matches(a.id) || !envName.matches(a.name)) return invoke.reject("A setting name isn't valid.")
        val value = a.value?.trim()
        scope.launch {
            try {
                if (value.isNullOrEmpty()) prefs.edit().remove(secretKey(a.id, a.name)).apply()
                else if (value.length > 4000) return@launch invoke.reject("That value is too long.")
                else writeKey(secretKey(a.id, a.name), value)
                invoke.resolve(JSObject().put("ok", true))
            } catch (_: Exception) {
                invoke.reject("It couldn't be saved on this phone.")
            }
        }
    }

    /** Which keys are saved for a server (names only). */
    @Command
    fun mcpSecretNames(invoke: Invoke) {
        val id = invoke.parseArgs(McpIdArgs::class.java).id
        invoke.resolve(JSObject().put("names", JSArray(prefs.all.keys.filter { it.startsWith("mcp:$id:") }.map { it.substringAfterLast(':') })))
    }

    // OpenRouter sign-in (https://openrouter.ai/docs/use-cases/oauth-pkce: localhost callbacks on any port)

    private fun urlSafe(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    @Command
    fun signInOpenRouter(invoke: Invoke) {
        signIn?.close()
        scope.launch {
            try {
                val random = SecureRandom()
                val verifier = urlSafe(ByteArray(32).also { random.nextBytes(it) })
                val challenge = urlSafe(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))
                val state = urlSafe(ByteArray(16).also { random.nextBytes(it) })
                val server = ServerSocket(0, 4, InetAddress.getByName("127.0.0.1")).also {
                    it.soTimeout = 600_000
                    signIn = it
                }
                val callback = "http://localhost:${server.localPort}/callback"
                val url = "https://openrouter.ai/auth?callback_url=${enc(callback)}&code_challenge=$challenge&code_challenge_method=S256" +
                    "&state=$state&key_label=${enc("Biomarker Tracker (Android)")}"
                activity.runOnUiThread { activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }

                var code: String? = null
                server.use { srv ->
                    while (code == null) {
                        srv.accept().use { socket ->
                            socket.soTimeout = 10_000
                            val line = socket.getInputStream().bufferedReader().readLine() ?: ""
                            val path = line.split(" ").getOrNull(1) ?: ""
                            val query = if (path.startsWith("/callback?")) {
                                path.substringAfter('?').split('&').mapNotNull { part ->
                                    val (k, v) = part.split('=', limit = 2).let { it[0] to it.getOrElse(1) { "" } }
                                    URLDecoder.decode(k, "UTF-8") to URLDecoder.decode(v, "UTF-8")
                                }.toMap()
                            } else emptyMap()
                            val ok = query["state"] == state && !query["code"].isNullOrBlank()
                            val page = if (ok) SIGNED_IN_PAGE else "<!doctype html><meta charset=utf-8><p>Not signed in. Go back to Biomarker Tracker and try again.</p>"
                            val bytes = page.toByteArray(Charsets.UTF_8)
                            socket.getOutputStream().apply {
                                write("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: ${bytes.size}\r\n\r\n".toByteArray(Charsets.US_ASCII))
                                write(bytes)
                                flush()
                            }
                            if (ok) code = query["code"]
                            else if (path.startsWith("/callback")) throw IllegalStateException("OpenRouter sign-in was cancelled or didn't finish. Try again.")
                        }
                    }
                }

                val exchange = (URL("https://openrouter.ai/api/v1/auth/keys").openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    instanceFollowRedirects = false
                    connectTimeout = 30_000
                    readTimeout = 60_000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                }
                try {
                    val body = JSONObject().put("code", code).put("code_verifier", verifier).put("code_challenge_method", "S256").toString()
                    exchange.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    if (exchange.responseCode != 200) throw IllegalStateException("OpenRouter didn't give the app a key (${exchange.responseCode}). Try again.")
                    val key = JSONObject(exchange.inputStream.bufferedReader().readText()).optString("key")
                    if (key.isBlank()) throw IllegalStateException("OpenRouter didn't give the app a key. Try again.")
                    writeKey("openrouter", key)
                } finally {
                    exchange.disconnect()
                }
                // Back to the app; Android may not allow this from the background, so the page also says to switch back.
                try {
                    activity.runOnUiThread { activity.startActivity(Intent(activity, activity.javaClass).addFlags(Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) }
                } catch (_: Exception) {
                }
                invoke.resolve(JSObject().put("ok", true))
            } catch (_: SocketTimeoutException) {
                invoke.reject("Sign-in took too long. Try again.")
            } catch (_: SocketException) {
                invoke.reject("Sign-in stopped.")
            } catch (e: Exception) {
                invoke.reject(e.message ?: "Sign-in failed. Try again.")
            } finally {
                signIn = null
            }
        }
    }

    @Command
    fun cancelSignIn(invoke: Invoke) {
        signIn?.close()
        signIn = null
        invoke.resolve(JSObject().put("ok", true))
    }
}
