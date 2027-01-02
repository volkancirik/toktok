package com.volkancirik.toktok

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.graphics.Color

/** The colors of the brand, from `public/themes.css`: one for a dark screen, one for a light screen. */
object Palette {
  private val agents = mapOf(
    "claude-code" to (0xFFD97757 to 0xFFC15F3C), "codex" to (0xFFABCA8C to 0xFF40552A), "cursor" to (0xFF8677CE to 0xFF956ED2),
    "antigravity" to (0xFF7AABFC to 0xFF1957BB), "grok" to (0xFFBD8EAC to 0xFF97297B), "opencode" to (0xFF82DFEB to 0xFF2E918C),
  )
  private const val EDGE_DARK = 0xFF666769
  private const val EDGE_LIGHT = 0xFF878581

  /** The color of an agent. It draws only the frame of its card. */
  fun agent(label: String, dark: Boolean): Color {
    val (d, l) = agents[label] ?: (EDGE_DARK to EDGE_LIGHT)
    return Color(if (dark) d else l)
  }

  /** Lines that come and go, and what you would lose. In light mode they are dark enough for small text. */
  fun added(dark: Boolean) = Color(if (dark) 0xFF8FBF92 else 0xFF39703F)

  fun removed(dark: Boolean) = Color(if (dark) 0xFFDC938A else 0xFFA8443A)

  // The colors by their part in TokTok. Only this file writes the names of their parts in Material 3.

  /** Text that says less: times, folders, notes. */
  val quiet: Color @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.onSurfaceVariant

  /** The ground of a choice or of a note. */
  val panel: Color @Composable @ReadOnlyComposable get() = MaterialTheme.colorScheme.surfaceVariant
}

@Composable
fun TokTokTheme(content: @Composable () -> Unit) {
  val colors = if (isSystemInDarkTheme()) {
    darkColorScheme(
      background = Color(0xFF131416), surface = Color(0xFF1B1C1F), surfaceVariant = Color(0xFF292B2F), onBackground = Color(0xFFDAD9D4),
      onSurface = Color(0xFFDAD9D4), onSurfaceVariant = Color(0xFF9B9B9E), outline = Color(0xFF34363B), primary = Color(0xFFDAD9D4),
      onPrimary = Color(0xFF131416), secondaryContainer = Color(0xFF292B2F), onSecondaryContainer = Color(0xFFDAD9D4),
    )
  } else {
    lightColorScheme(
      background = Color(0xFFECEAE4), surface = Color(0xFFFAF9F6), surfaceVariant = Color(0xFFE0DED8), onBackground = Color(0xFF2B2B2A),
      onSurface = Color(0xFF2B2B2A), onSurfaceVariant = Color(0xFF65655F), outline = Color(0xFFDBD9D2), primary = Color(0xFF2B2B2A),
      onPrimary = Color(0xFFFAF9F6), secondaryContainer = Color(0xFFE0DED8), onSecondaryContainer = Color(0xFF2B2B2A),
    )
  }
  MaterialTheme(colorScheme = colors, content = content)
}
