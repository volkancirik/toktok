package com.volkancirik.toktok

import android.app.Application
import android.os.Build
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.volkancirik.toktok.kit.Agent
import com.volkancirik.toktok.kit.DemoComputer
import com.volkancirik.toktok.kit.Feed
import com.volkancirik.toktok.kit.Link
import com.volkancirik.toktok.kit.Pairing
import com.volkancirik.toktok.kit.Problem
import com.volkancirik.toktok.kit.Settings
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/** Your computer as the app sees it: the link, the agents of the last event, and the state of the line. As `Computer.swift` of the iPhone app. */
class Computer(app: Application) : AndroidViewModel(app) {
  sealed class Line {
    data object Connecting : Line()
    data object Live : Line()
    /** The line broke, and the app tries again. */
    data class Away(val words: String) : Line()
    /** The key does not work any more, or TokTok is too old. Trying again does not help. */
    data class Stopped(val words: String) : Line()
  }

  private val keys = Keys(app)
  var pairing by mutableStateOf<Pairing?>(null)
    private set
  var agents by mutableStateOf<List<Agent>>(emptyList())
    private set
  var loading by mutableStateOf(true)
    private set
  var line by mutableStateOf<Line>(Line.Connecting)
    private set
  /** A short message after a tap, for example why an answer did not go out. */
  var note by mutableStateOf<String?>(null)
  /** The settings of the computer: what the buttons do, and how long a snooze is. */
  var settings by mutableStateOf(Settings())
    private set
  /** The made-up agents of "Try the demo", inside the app. The demo goes into no keystore, so the next start shows the pairing again. */
  var demo by mutableStateOf(false)
    private set
  private var link: Link? = null
  private var demoComputer: DemoComputer? = null

  private val userAgent: String = run {
    val version = try { app.packageManager.getPackageInfo(app.packageName, 0).versionName } catch (_: Exception) { null } ?: "0"
    Link.userAgent(version, Build.VERSION.RELEASE)
  }

  init {
    keys.load()?.let { use(it, Link(it, userAgent)) }
  }

  private fun use(p: Pairing, l: Link) {
    demoComputer?.close()
    demoComputer = null
    pairing = p
    link = l
    demo = false
    settings = Settings()
    // A note of the last computer or of the demo does not go to the next one.
    note = null
    agents = emptyList()
    loading = true
    line = Line.Connecting
  }

  private fun show(feed: Feed) {
    agents = feed.agents
    loading = feed.loading
    line = Line.Live
  }

  /** Pairs with a link of `toktok phone`. The app keeps the link only after the computer showed that it knows the key, and sent its agents. Gives the words of the problem, or null. */
  suspend fun pair(text: String): String? {
    val p = try { Pairing.parse(text) } catch (e: Pairing.Refused) { return words(e.why) }
    val l = Link(p, userAgent)
    return try {
      val feed = l.events().flowOn(Dispatchers.Default).first()
      use(p, l)
      show(feed)
      if (!keys.save(p)) note = "This phone could not keep the key in its keystore, so you must pair again after the next start."
      null
    } catch (e: CancellationException) {
      throw e
    } catch (e: Problem) {
      e.words
    } catch (_: Exception) {
      Problem.Unreachable().words
    }
  }

  /** Starts the demo: made-up agents that react to your taps. Nothing goes to a computer. */
  fun tryDemo() {
    val d = DemoComputer()
    use(DemoComputer.PAIRING, Link(DemoComputer.PAIRING, userAgent, d))
    demoComputer = d
    demo = true
  }

  /** Keeps the line to the computer open while the app is on the screen. After a break, it waits 1, 2, 4 … up to 15 seconds. */
  suspend fun run() {
    var wait = 1_000L
    line = Line.Connecting
    // The settings come after the first event: the line is open then, and a computer that is away does not hold up the feed.
    var asked = false
    while (currentCoroutineContext().isActive) {
      val l = link ?: return
      try {
        // The events come in on another thread, so a large list does not hold up the screen.
        l.events().flowOn(Dispatchers.Default).collect { feed ->
          if (link !== l) return@collect
          show(feed)
          wait = 1_000
          if (!asked) {
            asked = true
            // A slow answer of a computer that you left does not change the settings of the next one.
            viewModelScope.launch { runCatching { l.settings() }.getOrNull()?.let { if (link === l) settings = it } }
          }
        }
        line = Line.Away(Problem.Unreachable().words)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Problem) {
        if (e is Problem.Revoked || e is Problem.Stranger || e is Problem.TooOld || e is Problem.OtherCertificate) {
          // The old cards are not true any more, and the empty feed shows "Pair again".
          agents = emptyList()
          line = Line.Stopped(e.words)
          return
        }
        line = Line.Away(e.words)
      } catch (_: Exception) {
        line = Line.Away(Problem.Unreachable().words)
      }
      delay(wait)
      wait = minOf(wait * 2, 15_000)
    }
  }

  /** Picks an option of the open menu, with your own words for "Type something else". Gives true when it went out. */
  suspend fun answer(a: Agent, index: Int, words: String? = null): Boolean {
    val l = link ?: return false
    val menu = a.menu ?: return false
    return act { l.answer(a.key, menu.sig, index, words) }
  }

  suspend fun reply(a: Agent, r: Agent.Reply) = act { link?.say(a.key, r.say) }

  /** Does the work of a button. A problem goes into the note. Gives true when it worked. */
  private suspend fun act(job: suspend () -> Unit): Boolean = try {
    job()
    true
  } catch (e: CancellationException) {
    throw e
  } catch (e: Problem) {
    note = e.words
    false
  } catch (_: Exception) {
    note = Problem.Unreachable().words
    false
  }

  /** The card was on the screen for a moment. A problem here says nothing: it is not a tap of yours. */
  suspend fun seen(a: Agent) {
    try { link?.seen(a.key) } catch (e: CancellationException) { throw e } catch (_: Exception) {}
  }

  /** Removes the link from this phone. The computer still lists the phone until you remove it there. */
  fun forget() {
    // The demo has no link in the keystore. A link that is there stays.
    if (!demo) keys.forget()
    demoComputer?.close()
    demoComputer = null
    demo = false
    note = null
    pairing = null
    link = null
    agents = emptyList()
    line = Line.Connecting
  }

  override fun onCleared() {
    demoComputer?.close()
  }

  companion object {
    /** What the app says about a link that is not good. The words are close to the ones of the computer. */
    fun words(why: Pairing.Refusal) = when (why) {
      Pairing.Refusal.NotNear -> "This address is not in your own network and not in Tailscale."
      Pairing.Refusal.NotALink -> "This is not a link of TokTok. On your computer, run toktok phone."
    }
  }
}
