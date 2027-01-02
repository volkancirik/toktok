package com.volkancirik.toktok

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.currentStateAsState

class MainActivity : ComponentActivity() {
  private val computer: Computer by viewModels()

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    enableEdgeToEdge()
    setContent { TokTokTheme { Root(computer) } }
  }
}

/** The pairing until the app has a link, then the feed. The line to the computer is open only while the app is on the screen. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun Root(computer: Computer) {
  val state by LocalLifecycleOwner.current.lifecycle.currentStateAsState()
  val active = state.isAtLeast(Lifecycle.State.STARTED)
  val pairing = computer.pairing
  LaunchedEffect(pairing, active) { if (active && pairing != null) computer.run() }
  // The test tags are the ids that Maestro taps (android/maestro).
  Box(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.background).safeDrawingPadding().semantics { testTagsAsResourceId = true }) {
    if (pairing == null) PairScreen(computer) else FeedScreen(computer)
  }
}
