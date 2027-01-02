package com.volkancirik.toktok.kit

/**
 * The link in the QR code of `toktok phone`, for example `http://192.168.1.20:4747/#k=<id>.<key>&tls=<fingerprint>`.
 *
 * [id] has 8 hex characters. [key] has 32 hex characters: it goes into the keystore of the phone, and never out of the phone.
 * [base] is the address of the computer: the scheme, the host and the port, without the default port.
 * [tls] is the SHA-256 of the own certificate of TokTok (64 hex characters), or null. With it, the app uses TLS on the same port and
 * trusts only that certificate, so nobody else in the Wi-Fi can read or change what goes to the computer.
 */
data class Pairing(val id: String, val key: String, val base: String, val tls: String? = null) {
  /** The key stays out of logs and crash reports. */
  override fun toString() = "Pairing($base)"

  /** Where the requests go: with a fingerprint, https on the same host and port. */
  val address: String
    get() {
      if (tls == null) return base
      val (_, host, port) = parts(base) ?: return base
      return "https://$host:${port ?: 80}"
    }

  /** The link again, as the keystore keeps it. */
  val link: String get() = "$base/#k=$id.$key" + (tls?.let { "&tls=$it" } ?: "")

  /** The screens of the TokTok page that the app can open inside it, as `SCREENS` in public/app.js. A test checks that they are the same. */
  enum class Screen {
    terminal, changes, files, apps, points, next, limits, me, inbox, projects;

    /** The screen shows one agent. */
    val ofAgent: Boolean get() = this !in setOf(limits, me, inbox, projects)
  }

  /**
   * The page shows the key to its own script. So the app opens it only with encryption: TLS with the fingerprint of the link, https, or
   * an address of Tailscale (100.64.0.0/10, or a name of *.ts.net), which encrypts all its traffic.
   */
  val safePage: Boolean
    get() {
      if (tls != null) return true
      val (scheme, host) = parts(base) ?: return false
      if (scheme == "https" || host.endsWith(".ts.net")) return true
      val ip = ipv4(host) ?: return false
      return ip[0] == 100 && ip[1] in 64..127
    }

  /**
   * The app can look for the computer in the Wi-Fi when its address changes: the link has a fingerprint, and a number that is not of
   * Tailscale. An address of Tailscale does not change.
   */
  val findable: Boolean
    get() {
      if (tls == null) return false
      val ip = parts(base)?.let { ipv4(it.second) } ?: return false
      return !(ip[0] == 100 && ip[1] in 64..127)
    }

  /** The address of one screen of the page. The key is in the part after #, which a web view does not send. */
  fun page(screen: Screen, agent: String? = null): String =
    "$address/#k=$id.$key" + (agent?.let { "&a=${query(it)}" } ?: "") + "&open=${screen.name}"

  /** Why a link is not good. */
  enum class Refusal {
    /** The text is not a link of TokTok. */
    NotALink,
    /** The address is not in your own network and not in Tailscale. */
    NotNear,
  }

  class Refused(val why: Refusal) : Exception(why.name)

  companion object {
    /** The characters of a URL. Anything else, such as a space, makes the text no link. */
    private val urlCharacters = Regex("[A-Za-z0-9\\-._~:/?#\\[\\]@!$&'()*+,;=%]+")
    private val shape = Regex("([A-Za-z][A-Za-z0-9+.\\-]*)://([^/?#]*)([^#]*)(?:#(.*))?")
    private val fragment = Regex("k=([0-9a-f]{8})\\.([0-9a-f]{32})(?:&tls=([0-9a-f]{64}))?")

    /**
     * Reads the text of the QR code with the rules of `parse` in `src/computers.js`.
     *
     * Only an address in your own network or in Tailscale is good, so the key cannot go to a place on the internet. The cases in
     * `test/vectors/link.json` show each rule.
     */
    fun parse(text: String): Pairing {
      val t = text.trim()
      if (!urlCharacters.matches(t)) throw Refused(Refusal.NotALink)
      val m = shape.matchEntire(t) ?: throw Refused(Refusal.NotALink)
      val scheme = m.groupValues[1].lowercase()
      val authority = m.groupValues[2]
      val hash = m.groups[4]?.value ?: throw Refused(Refusal.NotALink)
      if (scheme != "http" && scheme != "https") throw Refused(Refusal.NotALink)
      // A user name or a password in the address.
      if ('@' in authority) throw Refused(Refusal.NotALink)
      val (rawHost, port) = hostAndPort(authority) ?: throw Refused(Refusal.NotALink)
      // The name is read with %2F, %23, %3F or %3A as / # ? :, and then the address would go to another host. The server refuses these too.
      // A letter written as %6D is that letter. The : and the brackets of an IPv6 address are good only as they are, not as %XX.
      val host = decode(rawHost)?.lowercase() ?: throw Refused(Refusal.NotALink)
      val plain = '%' !in rawHost
      if (host.isEmpty() || !host.all { it in 'a'..'z' || it in '0'..'9' || it in ".-" || (plain && it in ":[]") }) throw Refused(Refusal.NotALink)
      val f = fragment.matchEntire(hash) ?: throw Refused(Refusal.NotALink)
      val tls = f.groups[3]?.value
      // With https the certificate of Tailscale is the one to trust, so a fingerprint is only for http.
      if (tls != null && scheme != "http") throw Refused(Refusal.NotALink)
      val near = ipv4(host)?.let(::isNear) ?: (host == "localhost" || (scheme == "https" && host.endsWith(".ts.net")))
      if (!near) throw Refused(Refusal.NotNear)
      val shown = if (port == null || port == (if (scheme == "https") 443 else 80)) "" else ":$port"
      return Pairing(f.groupValues[1], f.groupValues[2], "$scheme://$host$shown", tls)
    }

    /** The host and the port of the part between // and the path. An IPv6 address keeps its brackets. Null when the port is not a number. */
    private fun hostAndPort(authority: String): Pair<String, Int?>? {
      val end = when {
        authority.startsWith("[") -> authority.indexOf(']').takeIf { it > 0 }?.plus(1) ?: return null
        ':' in authority -> authority.indexOf(':')
        else -> authority.length
      }
      val host = authority.substring(0, end)
      val rest = authority.substring(end)
      if (rest.isEmpty() || rest == ":") return host to null
      val digits = rest.removePrefix(":")
      if (!rest.startsWith(":") || digits.length > 5 || !digits.all { it in '0'..'9' }) return null
      val port = digits.toInt()
      return if (port <= 65535) host to port else null
    }

    /** The text with each %XX as its byte, read as UTF-8, or null for a % without two hex digits. */
    private fun decode(s: String): String? {
      val out = java.io.ByteArrayOutputStream()
      var i = 0
      while (i < s.length) {
        if (s[i] == '%') {
          if (i + 3 > s.length) return null
          val hex = s.substring(i + 1, i + 3)
          if (!hex.all { it in '0'..'9' || it in 'a'..'f' || it in 'A'..'F' }) return null
          out.write(hex.toInt(16))
          i += 3
        } else {
          out.write(s[i].toString().toByteArray(Charsets.UTF_8))
          i++
        }
      }
      return out.toByteArray().toString(Charsets.UTF_8)
    }

    /** The scheme, the host and the port of a base that [parse] made. */
    internal fun parts(base: String): Triple<String, String, Int?>? {
      val m = shape.matchEntire(base) ?: return null
      val (host, port) = hostAndPort(m.groupValues[2]) ?: return null
      return Triple(m.groupValues[1], host, port)
    }

    /**
     * The four numbers of an IPv4 address, or null for anything else.
     *
     * A number with a leading zero is not a number here: the system and the server can read `010` as 8, so the address could be one on
     * the internet. A link of TokTok never has one.
     */
    internal fun ipv4(host: String): List<Int>? {
      val parts = host.split(".")
      if (parts.size != 4) return null
      val numbers = parts.map { p ->
        if (p.isEmpty() || p.length > 3 || !p.all { it in '0'..'9' } || (p != "0" && p[0] == '0')) return null
        p.toInt().takeIf { it <= 255 } ?: return null
      }
      return numbers
    }

    /** Your own network (10/8, 172.16/12, 192.168/16), Tailscale (100.64/10) and this computer (127/8). */
    internal fun isNear(ip: List<Int>): Boolean = when {
      ip[0] == 10 || ip[0] == 127 -> true
      ip[0] == 192 && ip[1] == 168 -> true
      ip[0] == 172 && ip[1] in 16..31 -> true
      ip[0] == 100 && ip[1] in 64..127 -> true
      else -> false
    }

    /** The text of a query value: only ASCII letters, numbers and -._~ stay as they are. */
    fun query(value: String): String = buildString {
      for (b in value.toByteArray(Charsets.UTF_8)) {
        val c = b.toInt() and 0xff
        val ch = c.toChar()
        if (ch in 'a'..'z' || ch in 'A'..'Z' || ch in '0'..'9' || ch in "-._~") append(ch) else append("%%%02X".format(c))
      }
    }
  }
}
