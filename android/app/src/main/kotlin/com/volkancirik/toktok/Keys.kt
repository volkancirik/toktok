package com.volkancirik.toktok

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import com.volkancirik.toktok.kit.DemoComputer
import com.volkancirik.toktok.kit.Pairing
import java.io.File
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * The link to the computer on this phone: the address, the id and the key.
 *
 * A key of the Android Keystore encrypts it (AES-GCM), and that key never leaves the Keystore. The encrypted link is a file of the app,
 * which goes into no backup and to no other phone (`data_extraction_rules.xml`). Android deletes both when you delete the app.
 */
class Keys(context: Context) {
  private val file = AtomicFile(File(context.noBackupFilesDir, "link"))

  private companion object {
    const val ALIAS = "toktok-link"
    const val STORE = "AndroidKeyStore"
  }

  private fun store(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

  private fun key(): SecretKey {
    (store().getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
    g.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build(),
    )
    return g.generateKey()
  }

  /** The link of the last pairing, or null. The link goes through the same rules again, so an old or broken entry is no link. */
  fun load(): Pairing? = try {
    val all = ByteBuffer.wrap(file.readFully())
    val iv = ByteArray(all.get().toInt()).also(all::get)
    val sealed = ByteArray(all.remaining()).also(all::get)
    val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv)) }
    Pairing.parse(c.doFinal(sealed).toString(Charsets.UTF_8))
  } catch (_: Exception) {
    null
  }

  /** Keeps the link. The demo never goes in, and never takes the place of a real link. A change in place: when it does not work, the old link stays. */
  fun save(p: Pairing): Boolean {
    if (p == DemoComputer.PAIRING) return false
    val out = try { file.startWrite() } catch (_: Exception) { return false }
    return try {
      val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
      val sealed = c.doFinal(p.link.toByteArray(Charsets.UTF_8))
      out.write(byteArrayOf(c.iv.size.toByte()) + c.iv + sealed)
      file.finishWrite(out)
      true
    } catch (_: Exception) {
      file.failWrite(out)
      false
    }
  }

  /** Removes the link from this phone. The computer still lists the phone until you remove it there. */
  fun forget() {
    file.delete()
  }
}
