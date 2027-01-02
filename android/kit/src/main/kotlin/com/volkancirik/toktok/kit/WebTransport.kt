package com.volkancirik.toktok.kit

import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Proxy
import java.net.URL
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.atomic.AtomicBoolean
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSession
import javax.net.ssl.SSLSocketFactory
import javax.net.ssl.X509TrustManager
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The transport of the app: HttpURLConnection, with no cookies, no cache and no redirects.
 *
 * With [pin], the SHA-256 of a certificate as 64 hex characters, it trusts that certificate and no other. It does not ask the system,
 * because nobody else signed the certificate of TokTok. A coroutine that stops closes its connection at once.
 */
class WebTransport(pin: String? = null) : Transport {
  companion object {
    /** The largest answer: a picture of [Link.MOST_PICTURE] bytes, with room to spare. */
    const val MOST_ANSWER = Link.MOST_PICTURE + 1_000_000
  }

  private val pin = pin?.let(::Pin)
  private val sockets: SSLSocketFactory? = this.pin?.let { p -> SSLContext.getInstance("TLS").apply { init(null, arrayOf(p), null) }.socketFactory }

  private fun open(r: Request): HttpURLConnection {
    // Straight to the computer in your own network or in Tailscale, never through a proxy of the Wi-Fi.
    val c = URL(r.url).openConnection(Proxy.NO_PROXY) as HttpURLConnection
    if (c is HttpsURLConnection && sockets != null && pin != null) {
      c.sslSocketFactory = sockets
      c.hostnameVerifier = pin
    }
    c.requestMethod = r.method
    c.useCaches = false
    // A redirect could send the request to another host.
    c.instanceFollowRedirects = false
    c.connectTimeout = 15_000
    c.readTimeout = r.timeoutMs.toInt()
    for ((k, v) in r.headers) c.setRequestProperty(k, v)
    return c
  }

  /**
   * A refused certificate ends the request with an error of TLS. Then the words say why. Another error, such as a computer that does not
   * answer, keeps its own words, also after a refusal of an earlier request.
   */
  private fun problem(e: Exception): Exception = if (e is SSLException && pin?.refused == true) Problem.OtherCertificate() else e

  /** Runs [job] on a thread for network work, and closes the connection when the coroutine stops before the job ends. */
  private suspend fun <T> guarded(c: HttpURLConnection, job: () -> T): T = coroutineScope {
    val done = AtomicBoolean(false)
    // Android refuses network work on the main thread, and the end of a TLS connection writes to it.
    val closer = launch(Dispatchers.IO, start = CoroutineStart.UNDISPATCHED) {
      try { awaitCancellation() } finally { if (!done.get()) c.disconnect() }
    }
    try {
      withContext(Dispatchers.IO) { job() }
    } catch (e: Exception) {
      // The closer ended the connection, and the job failed on it: the coroutine stopped, and that is all.
      currentCoroutineContext().ensureActive()
      throw e
    } finally {
      done.set(true)
      closer.cancel()
    }
  }

  /** Sends the request and gives the code of the answer. */
  private fun start(c: HttpURLConnection, r: Request): Int {
    try {
      r.body?.let { body ->
        c.doOutput = true
        c.setFixedLengthStreamingMode(body.size)
        c.outputStream.use { it.write(body) }
      }
      return c.responseCode
    } catch (e: Exception) {
      throw problem(e)
    }
  }

  private fun answer(c: HttpURLConnection, status: Int): InputStream? = if (status >= 400) c.errorStream else c.inputStream

  /** All of an answer, up to [MOST_ANSWER]. A device that sends more, before or after the proof, cannot fill the memory of the phone. */
  private fun read(c: HttpURLConnection, input: InputStream): ByteArray {
    fun large() = Problem.Refused("The computer sent an answer that is too large for the phone.")
    if (c.contentLengthLong > MOST_ANSWER) throw large()
    val out = ByteArrayOutputStream()
    val buffer = ByteArray(16_384)
    while (true) {
      val count = input.read(buffer)
      if (count < 0) return out.toByteArray()
      if (out.size() + count > MOST_ANSWER) throw large()
      out.write(buffer, 0, count)
    }
  }

  override suspend fun send(r: Request): Response {
    val c = open(r)
    return guarded(c) {
      val status = start(c, r)
      val body = try { answer(c, status)?.use { read(c, it) } ?: ByteArray(0) } catch (e: Exception) { throw problem(e) }
      Response(status, body)
    }
  }

  override suspend fun stream(r: Request): Lines {
    val c = open(r)
    // A coroutine that stops just after the answer came would leave the line open with nobody who reads it.
    val status = try { guarded(c) { start(c, r) } } catch (e: Throwable) { Thread({ c.disconnect() }, "toktok-close").start(); throw e }
    return object : Lines {
      override val status = status

      /** The lines of the answer, as they come, also the empty ones: an event ends with one. */
      override val lines: Flow<String> = flow {
        coroutineScope {
          val done = AtomicBoolean(false)
          val closer = launch(Dispatchers.IO, start = CoroutineStart.UNDISPATCHED) { try { awaitCancellation() } finally { if (!done.get()) c.disconnect() } }
          try {
            val input = answer(c, status) ?: return@coroutineScope
            val line = ByteArrayOutputStream()
            val buffer = ByteArray(16_384)
            while (true) {
              val count = input.read(buffer)
              if (count < 0) break
              for (i in 0 until count) {
                val b = buffer[i]
                if (b == '\n'.code.toByte()) {
                  val bytes = line.toByteArray()
                  val end = if (bytes.isNotEmpty() && bytes.last() == '\r'.code.toByte()) bytes.size - 1 else bytes.size
                  emit(String(bytes, 0, end, Charsets.UTF_8))
                  line.reset()
                } else {
                  line.write(b.toInt())
                  if (line.size() > 32_000_000) throw java.io.IOException("A line of the computer is too long.")
                }
              }
            }
          } catch (e: java.io.IOException) {
            // The closer ended the connection, and the read failed on it: the coroutine stopped, and that is all.
            currentCoroutineContext().ensureActive()
            throw e
          } finally {
            done.set(true)
            closer.cancel()
          }
        }
      }.flowOn(Dispatchers.IO)

      /** The end of a TLS connection writes to it, which Android refuses on the main thread. So another thread ends it. */
      override fun close() {
        Thread({ c.disconnect() }, "toktok-close").start()
      }
    }
  }
}

/** Trusts one certificate: the one with this SHA-256. The same check is the name check of the connection, as the certificate has no name of the Wi-Fi. */
internal class Pin(private val sha256: String) : X509TrustManager, HostnameVerifier {
  /** True when the last certificate was another one. */
  @Volatile var refused = false
    private set

  companion object {
    fun hex(der: ByteArray): String = Signer.hex(MessageDigest.getInstance("SHA-256").digest(der))
  }

  override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    val same = !chain.isNullOrEmpty() && hex(chain[0].encoded) == sha256
    refused = !same
    if (!same) throw CertificateException("The computer shows another certificate than the one of the link.")
  }

  override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) = throw CertificateException("The app trusts no client.")

  override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()

  override fun verify(hostname: String?, session: SSLSession?): Boolean =
    try { session?.peerCertificates?.firstOrNull()?.encoded?.let(::hex) == sha256 } catch (_: Exception) { false }
}
