package com.volkancirik.toktok.kit

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

/** The server checks the same files in `test/vectors.test.js`, and so does the iPhone app. So the apps and the server agree on each case. */
class SharedCasesTest {
  private fun cases(name: String): List<JsonObject> {
    val dir = System.getProperty("toktok.vectors") ?: error("The build gives the folder test/vectors in toktok.vectors.")
    return Json.parseToJsonElement(File(dir, "$name.json").readText()).jsonObject.getValue("cases").jsonArray.map { it.jsonObject }
  }

  private fun JsonObject.s(k: String) = J.str(this[k])

  @Test
  fun eachSignatureIsTheOneOfTheServer() {
    val all = cases("sign")
    assertTrue(all.isNotEmpty())
    for (c in all) {
      val n = J.long(c["n"]) ?: fail("${c.s("about")}: no number")
      assertEquals(c.s("sig"), Signer.sign(c.s("k")!!, c.s("session")!!, n, c.s("method")!!, c.s("path")!!, c.s("body")!!), c.s("about"))
      assertEquals(c.s("header"), Signer.header(c.s("id")!!, c.s("k")!!, c.s("session")!!, n, c.s("method")!!, c.s("path")!!, c.s("body")!!), c.s("about"))
    }
  }

  @Test
  fun eachProofIsTheOneOfTheServer() {
    val all = cases("proof")
    assertTrue(all.size >= 2)
    for (c in all) assertEquals(c.s("proof"), Signer.proof(c.s("k")!!, c.s("ask")!!, c.s("session")!!, J.long(c["now"])!!), c.s("about"))
  }

  @Test
  fun eachLinkIsReadAsTheServerReadsIt() {
    val all = cases("link")
    assertTrue(all.any { J.bool(it["ok"]) == true } && all.any { it.s("why") == "near" } && all.any { it.s("why") == "link" })
    for (c in all) {
      val about = c.s("about")
      val p = try {
        Pairing.parse(c.s("link")!!)
      } catch (e: Pairing.Refused) {
        assertTrue(J.bool(c["ok"]) == false, "$about: the server takes this link")
        assertEquals(c.s("why"), if (e.why == Pairing.Refusal.NotNear) "near" else "link", about)
        continue
      }
      if (J.bool(c["ok"]) != true) fail("$about: the server refuses this link")
      assertEquals(Pairing(c.s("id") ?: "", c.s("k") ?: "", c.s("base") ?: "", c.s("tls")), p, about)
      assertEquals(c.s("address") ?: c.s("base"), p.address, about)
      // The keystore keeps the link in this form, and gives back the same pairing.
      assertEquals(p, Pairing.parse(p.link), about)
    }
  }

  @Test
  fun aNameIsNotAnAddress() {
    assertEquals(listOf(192, 168, 1, 20), Pairing.ipv4("192.168.1.20"))
    assertEquals(listOf(10, 0, 0, 0), Pairing.ipv4("10.0.0.0"))
    for (host in listOf("192.168.1", "192.168.1.256", "1.2.3.4.5", "a.b.c.d", "192.168.1.", "１.2.3.4", "010.0.0.1", "192.168.01.20", "0x0a.0.0.1")) {
      assertNull(Pairing.ipv4(host), host)
    }
  }

  @Test
  fun aLinkWithSignsOutsideOfAnAddressIsNoLink() {
    for (text in listOf("http://192.168.1.20:4747/a b#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef", "http://192.168.1.20:47x7/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef", "http://na%+1e.example.ts.net/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef", "http://192.168.1.20:99999/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef")) {
      val why = try { Pairing.parse(text); null } catch (e: Pairing.Refused) { e.why }
      assertEquals(Pairing.Refusal.NotALink, why, text)
    }
  }

  @Test
  fun theKeyStaysOutOfTheTextOfAPairing() {
    val p = Pairing.parse("http://192.168.1.20:4747/#k=0a1b2c3d.deadbeefdeadbeefdeadbeefdeadbeef")
    assertTrue("deadbeef" !in p.toString())
  }
}
