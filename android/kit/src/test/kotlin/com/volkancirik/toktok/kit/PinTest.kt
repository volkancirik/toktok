package com.volkancirik.toktok.kit

import com.sun.net.httpserver.HttpsConfigurator
import com.sun.net.httpserver.HttpsServer
import java.io.File
import java.net.InetSocketAddress
import java.security.KeyStore
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.KeyManagerFactory
import javax.net.ssl.SSLContext
import kotlin.io.path.createTempDirectory
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout

/** The transport of the app against a real TLS server on this computer, with a certificate of its own, as TokTok has one. */
class PinTest {
  private val dir = createTempDirectory("toktok-pin").toFile()
  private val servers = mutableListOf<HttpsServer>()

  @AfterTest
  fun end() {
    servers.forEach { it.stop(0) }
    dir.deleteRecursively()
  }

  /** A new certificate with a P-256 key, as TokTok makes one, and its SHA-256. keytool comes with the JDK. */
  private fun certificate(name: String): Pair<SSLContext, String> {
    val pass = Signer.hex(ByteArray(12).also(SecureRandom()::nextBytes))
    val file = File(dir, "$name.p12")
    val keytool = File(System.getProperty("java.home"), "bin/keytool").path
    val p = ProcessBuilder(keytool, "-genkeypair", "-alias", "toktok", "-keyalg", "EC", "-groupname", "secp256r1", "-dname", "CN=toktok", "-validity", "2",
      "-keystore", file.path, "-storetype", "PKCS12", "-storepass", pass, "-keypass", pass).redirectErrorStream(true).start()
    val out = p.inputStream.readBytes().toString(Charsets.UTF_8)
    check(p.waitFor() == 0) { "keytool: $out" }
    val ks = KeyStore.getInstance("PKCS12").apply { file.inputStream().use { load(it, pass.toCharArray()) } }
    val kmf = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm()).apply { init(ks, pass.toCharArray()) }
    val ctx = SSLContext.getInstance("TLS").apply { init(kmf.keyManagers, null, null) }
    return ctx to Pin.hex((ks.getCertificate("toktok") as X509Certificate).encoded)
  }

  /** A TLS server on 127.0.0.1 that answers each request with 200, and the live events with two lines of one event. */
  private fun server(ctx: SSLContext): Pair<Int, () -> Int> {
    var asks = 0
    val s = HttpsServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    s.httpsConfigurator = HttpsConfigurator(ctx)
    s.createContext("/") { x ->
      synchronized(this) { asks++ }
      val events = x.requestURI.path == "/api/v1/stream"
      val body = (if (events) "data: {\"agents\":[{\"key\":\"a\"}]}\r\n\r\n" else """{"ok":true}""").toByteArray()
      x.sendResponseHeaders(200, if (events) 0 else body.size.toLong())
      x.responseBody.use { it.write(body); if (events) { it.flush(); Thread.sleep(2_000) } }
    }
    s.start()
    servers.add(s)
    return s.address.port to { synchronized(this) { asks } }
  }

  private fun request(port: Int, path: String = "/api/v1/config") = Request("GET", "https://127.0.0.1:$port$path", mapOf("User-Agent" to LinkTest.AGENT), null, 5_000)

  @Test
  fun theAppTrustsOnlyTheCertificateOfItsLink() = runBlocking {
    val (ctx, sha) = certificate("own")
    val (port, asks) = server(ctx)
    assertEquals(200, WebTransport(sha).send(request(port)).status)
    assertEquals(1, asks())
    // Another fingerprint: the request does not get to the server, and the words say why.
    val (_, other) = certificate("other")
    assertFailsWith<Problem.OtherCertificate> { WebTransport(other).send(request(port)) }
    assertEquals(1, asks())
    // Without a fingerprint the system decides, and it does not know the certificate of TokTok.
    assertFailsWith<javax.net.ssl.SSLException> { WebTransport().send(request(port)) }
    assertEquals(1, asks())
  }

  /** After a refusal of another certificate, a computer that does not answer is not "another certificate": the app must try again. */
  @Test
  fun aWrongCertificateDoesNotChangeTheWordsOfALaterError() = runBlocking {
    val (ctx, _) = certificate("own")
    val (port, _) = server(ctx)
    val (_, other) = certificate("other")
    val t = WebTransport(other)
    assertFailsWith<Problem.OtherCertificate> { t.send(request(port)) }
    servers.forEach { it.stop(0) }
    val e = assertFailsWith<Exception> { t.send(request(port)) }
    assertTrue(e !is Problem.OtherCertificate, "got $e")
  }

  /** A device at the address cannot fill the memory of the phone with one answer. */
  @Test
  fun anAnswerThatIsTooLargeIsRefused() = runBlocking {
    val (ctx, sha) = certificate("own")
    val s = HttpsServer.create(InetSocketAddress("127.0.0.1", 0), 0)
    s.httpsConfigurator = HttpsConfigurator(ctx)
    val chunk = ByteArray(1_000_000) { 'a'.code.toByte() }
    s.createContext("/said") { x -> x.sendResponseHeaders(200, WebTransport.MOST_ANSWER + 1L); x.responseBody.use { it.write(chunk) } }
    // Without a length: the app stops reading at the limit.
    s.createContext("/long") { x ->
      x.sendResponseHeaders(200, 0)
      try { x.responseBody.use { o -> repeat(WebTransport.MOST_ANSWER / chunk.size + 2) { o.write(chunk) } } } catch (_: java.io.IOException) {}
    }
    s.start()
    servers.add(s)
    for (path in listOf("/said", "/long")) {
      val e = assertFailsWith<Problem.Refused> { withTimeout(20_000) { WebTransport(sha).send(request(s.address.port, path)) } }
      assertTrue("too large" in e.words, e.words)
    }
  }

  @Test
  fun theLiveEventsComeLineByLineAlsoTheEmptyOne() = runBlocking {
    val (ctx, sha) = certificate("own")
    val (port, _) = server(ctx)
    val lines = WebTransport(sha).stream(request(port, "/api/v1/stream").let { Request(it.method, it.url, it.headers, null, Link.STREAM_WAIT) })
    assertEquals(200, lines.status)
    // The line stays open after the event: the app takes the first two lines and stops, so the connection closes.
    val got = withTimeout(5_000) { lines.lines.take(2).toList() }
    assertEquals(listOf("data: {\"agents\":[{\"key\":\"a\"}]}", ""), got)
    lines.close()
  }

  @Test
  fun withAFingerprintTheRequestsGoWithTlsToTheSamePort() {
    val p = Pairing.parse("http://192.168.1.20:4747/#k=0a1b2c3d.${"deadbeef".repeat(4)}&tls=${"ab".repeat(32)}")
    assertEquals("https://192.168.1.20:4747", p.address)
    assertTrue(p.findable)
    assertTrue(!Pairing.parse("http://100.101.102.103:4747/#k=0a1b2c3d.${"deadbeef".repeat(4)}&tls=${"ab".repeat(32)}").findable)
    assertTrue(!Pairing.parse("http://192.168.1.20:4747/#k=0a1b2c3d.${"deadbeef".repeat(4)}").findable)
  }
}
