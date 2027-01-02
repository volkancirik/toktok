package com.volkancirik.toktok.kit

import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** Signs each request in the same way as the page (`public/link.js`), so the server (`src/auth.js`) accepts it. The key itself never goes out. */
object Signer {
  /**
   * The HMAC-SHA256 of the session, the number, the method, the path with its query, and the body, with a line break between them.
   *
   * The key of the HMAC is the key text as UTF-8 bytes: the 32 characters, not the 16 bytes that they stand for. The body is the exact
   * text that goes out. It is empty for a GET.
   */
  fun sign(key: String, session: String, n: Long, method: String, path: String, body: String): String =
    hmac(key, listOf(session, n.toString(), method, path, body))

  /** The value of the `x-toktok` header: the id of the key, the session, the number and the signature. */
  fun header(id: String, key: String, session: String, n: Long, method: String, path: String, body: String): String =
    "$id:$session:$n:${sign(key, session, n, method, path, body)}"

  /**
   * The proof in the answer of hello: the computer shows that it knows the key, and the key does not go out. The HMAC of "answer", the
   * question of the app, the session and the clock of the computer. So a stranger in the Wi-Fi who answers at the address of your
   * computer gets no request from the app.
   */
  fun proof(key: String, ask: String, session: String, now: Long): String = hmac(key, listOf("answer", ask, session, now.toString()))

  internal fun hmac(key: String, lines: List<String>): String {
    val mac = Mac.getInstance("HmacSHA256")
    mac.init(SecretKeySpec(key.toByteArray(Charsets.UTF_8), "HmacSHA256"))
    return hex(mac.doFinal(lines.joinToString("\n").toByteArray(Charsets.UTF_8)))
  }

  internal fun hex(bytes: ByteArray): String = bytes.joinToString("") { "%02x".format(it.toInt() and 0xff) }
}
