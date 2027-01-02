package com.volkancirik.toktok.kit

import kotlinx.serialization.json.JsonElement

/** The settings of TokTok on the computer that the app uses (`GET /api/v1/config`). You change them on the computer, in Settings. */
data class Settings(
  /** The name of the computer. */
  val name: String = "",
  /** How long a snooze hides a card. */
  val snoozeMinutes: Int = 30,
  /** A snoozed card comes back early when its agent needs you. */
  val snoozeWakes: Boolean = true,
  /** What each button of a card does. */
  val buttons: Buttons = Buttons(),
  /** Words that one tap in the chat sends, such as "Run the tests". You write them on the computer, in Settings. */
  val savedReplies: List<String> = emptyList(),
) {
  /** The buttons of a card. The names are those of the web page: heart, double tap, comment, bookmark (save) and share. */
  data class Buttons(
    val heart: Action = Action.Thumbs,
    val doubleTap: Action = Action.Thumbs,
    val comment: Action = Action.Chat,
    val save: Action = Action.Snooze,
    val share: Action = Action.Share,
  )

  /** What a button does. The web page has more: the full terminal, the tab on the computer and the project. */
  enum class Action(val text: String) {
    /** A heart. TokTok types a thumbs up, but not when the agent asks something. */
    Thumbs("thumbs"),
    /** TokTok types the text for "go on". */
    Continue("continue"),
    Chat("chat"),
    Snooze("snooze"),
    Pin("pin"),
    Share("share"),
    /** The button is a heart that only counts. */
    None("none");

    companion object {
      fun of(text: String?): Action? = entries.firstOrNull { it.text == text }
    }
  }

  /** The words after a snooze, as the web page says them. */
  val snoozeWords: String get() = "Snoozed for $snoozeMinutes min${if (snoozeWakes) ", or until it needs you" else ""}"

  companion object {
    /** Reads the answer of `/api/v1/config`, or null when it is not an object. An action that the app does not have keeps the usual one of that button. */
    fun of(e: JsonElement?): Settings? {
      val o = J.obj(e) ?: return null
      val inner = J.obj(o["config"])
      val b = J.obj(inner?.get("buttons"))
      val usual = Buttons()
      fun take(k: String, d: Action) = Action.of(J.str(b?.get(k))) ?: d
      return Settings(
        name = J.str(o["name"]) ?: "",
        snoozeMinutes = J.int(inner?.get("snoozeMinutes")) ?: 30,
        snoozeWakes = J.bool(inner?.get("snoozeWakes")) ?: true,
        buttons = Buttons(take("heart", usual.heart), take("doubleTap", usual.doubleTap), take("comment", usual.comment), take("save", usual.save), take("share", usual.share)),
        // Empty words make no button.
        savedReplies = (J.strs(inner?.get("savedReplies")) ?: emptyList()).map { it.trim() }.filter { it.isNotEmpty() },
      )
    }
  }
}

/** A `/` command or a skill of an agent, for the list under the text field of the chat. [text] says what it does. */
data class Command(val name: String, val text: String)
