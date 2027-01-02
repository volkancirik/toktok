package com.volkancirik.toktok

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch

/** The first screen: the link of `toktok phone`, or the demo. */
@Composable
fun PairScreen(computer: Computer) {
  var link by rememberSaveable { mutableStateOf("") }
  var result by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  val scope = rememberCoroutineScope()
  val clipboard = LocalClipboard.current

  fun connect(text: String) {
    if (busy) return
    busy = true
    result = null
    scope.launch {
      result = computer.pair(text)
      busy = false
    }
  }

  Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Text("TokTok", style = MaterialTheme.typography.headlineLarge)
    Text("On your computer, run toktok phone.", color = Palette.quiet)
    // The app reads the clipboard only when you tap this button.
    Button(
      onClick = { scope.launch { clipboard.getClipEntry()?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.text?.toString()?.let { link = it; connect(it) } } },
      enabled = !busy, modifier = Modifier.fillMaxWidth().testTag("paste"),
    ) { Text("Paste the link") }
    Text("Or type its link", style = MaterialTheme.typography.titleSmall)
    OutlinedTextField(
      value = link, onValueChange = { link = it }, placeholder = { Text("http://…/#k=…") }, singleLine = true,
      keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, autoCorrectEnabled = false, keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
      modifier = Modifier.fillMaxWidth().testTag("link"),
    )
    Button(onClick = { connect(link) }, enabled = !busy && link.isNotBlank(), modifier = Modifier.fillMaxWidth().testTag("connect")) {
      Text(if (busy) "Connecting…" else "Connect")
    }
    result?.let { Text(it, modifier = Modifier.testTag("result")) }
    OutlinedButton(onClick = { computer.tryDemo() }, enabled = !busy, modifier = Modifier.fillMaxWidth().testTag("demo")) { Text("Try the demo") }
    Text("Made-up agents that react to your taps. Nothing goes to a computer.", style = MaterialTheme.typography.bodySmall, color = Palette.quiet)
  }
}
