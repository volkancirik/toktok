package com.volkancirik.toktok.kit

import java.text.NumberFormat
import java.util.Locale
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject

/**
 * One agent, as the live events of TokTok give it (`GET /api/v1/stream`).
 *
 * Only the fields that the app uses. A field that the app does not know stays out, and a field that is missing gets an empty value. So a
 * newer TokTok on the computer does not break the app. The iPhone app reads the same fields in the same way (`Feed.swift`).
 */
data class Agent(
  val key: String,
  /** The program: claude, codex, grok and more. */
  val kind: String = "",
  /** The name to show for the program, for example "claude-code". */
  val label: String = kind,
  val title: String = "",
  val folder: String = "",
  /** The folder where the agent works: a copy of the project can be in another place than its home. */
  val cwd: String = "",
  val group: Group = Group.Working,
  /** Why the card is here, for example "Waits for approval, 6 min". */
  val why: String = "",
  /** What the agent did, for example "Edited 1 file, 41 tests pass". */
  val facts: String = "",
  val branch: String = "",
  /** The error of the agent, or of its model. */
  val error: String? = null,
  /** The menu that is open in the terminal of the agent: a question or an approval. */
  val menu: Menu? = null,
  /** Short answers for an agent that asks something in plain text. */
  val replies: List<Reply> = emptyList(),
  val pinned: Boolean = false,
  /** A snoozed card stays out of the feed until its time ends, or until the agent needs you. */
  val snoozed: Boolean = false,
  /** What the agent does now, in more detail than the group: for example "approval", "asks", "limit" or "done". */
  val state: String = "",
  /** What happened in the session, the oldest first: your messages, the answers, the commands and the edits. */
  val steps: List<Step> = emptyList(),
  val hearts: Int = 0,
  /** The number of messages in the chat. */
  val chats: Int = 0,
  /** The other computer of the agent, when it is not this one. */
  val computer: String? = null,
) {
  /** The order of need: waiting first, then trouble, then working, then done. idle: the agent is open, but nobody gave it work. */
  enum class Group {
    Waiting, Trouble, Working, Done, Idle;

    companion object {
      /** A group that a newer TokTok adds is shown as working: the app has no words for it. */
      fun of(text: String?): Group = entries.firstOrNull { it.name.lowercase() == text } ?: Working
    }
  }

  data class Menu(
    /** "question", "approval" or "trust". Other kinds can come. */
    val kind: String,
    val title: String,
    /** The command that the agent wants to run, for an approval. */
    val command: String?,
    /** Only the end of the command is on the screen: its start is above it. */
    val part: Boolean,
    /** The lines of the screen above the menu, when the approval has no command and no edit. */
    val context: List<String>,
    /** The change of a file that the agent wants to make, for an approval. */
    val edit: Change?,
    /** What the command deletes, for an approval: TokTok reads it from the files before you answer. */
    val loss: Loss?,
    /** The mark of this menu. An answer with an old mark does nothing, because the menu changed. */
    val sig: String,
    val options: List<Option>,
  )

  /** A change of one file: the lines that go and the lines that come, as `edit` in `src/facts.js`. */
  data class Change(
    /** The file, from the folder of the agent. */
    val file: String,
    /** The first lines that come (up to 40) and that go (up to 14). */
    val add: List<String>,
    val del: List<String>,
    /** The number of lines that come and go. */
    val plus: Int,
    val minus: Int,
    /** The file goes away. */
    val gone: Boolean,
    /** The change is a part of the file. Without it, the agent can write the whole file new. */
    val patch: Boolean,
  ) {
    /** The name of the file, and its folder with a slash at the end, or "". */
    val name: String get() = file.split("/").last()
    val place: String get() = file.dropLast(name.length)

    /** The first words, as on the web page (`editScene` in `public/clip.js`): "Edits in src/". */
    val words: String get() = (if (gone) "Deletes" else if (minus > 0) "Edits" else "Writes") + (if (place.isEmpty()) "" else " in $place")

    /** "Lines: 3 added, 1 removed". */
    val lines: String
      get() {
        val counts = if (gone) "${Loss.count(minus, "line")} removed" else listOfNotNull(if (plus > 0) "$plus added" else null, if (minus > 0) "$minus removed" else null).joinToString(", ")
        return "Lines: ${counts.ifEmpty { "none" }}"
      }
  }

  /** The files that a command deletes, as `loss` in `src/facts.js`. */
  data class Loss(
    /** All files, and all their lines. With [more], TokTok stopped to count, and there are more. */
    val count: Int,
    val lines: Int,
    val more: Boolean,
    /** Up to 7 files, the longest first. */
    val files: List<File>,
  ) {
    /** [lines] is null for a file that is not text, or too large to read. Then the size tells how much goes. */
    data class File(val file: String, val lines: Int?, val bytes: Int)

    /** The words above the files, as on the web page. */
    val words: String
      get() {
        val up = if (more) "more than " else ""
        return "This deletes $up${count(count, "file")}, $up${count(lines, "line")}"
      }

    /** The folder that all files share, to leave out of each name. */
    val shared: String
      get() {
        val first = files.firstOrNull() ?: return ""
        val slash = first.file.lastIndexOf('/')
        if (slash < 0) return ""
        val dir = first.file.substring(0, slash + 1)
        return if (files.all { it.file.startsWith(dir) }) dir else ""
      }

    companion object {
      /** A number with a comma in each thousand, and the word in the plural when it is not 1: "1,284 lines". */
      fun count(n: Int, word: String): String = "${number(n)} $word${if (n == 1) "" else "s"}"

      fun number(n: Int): String = NumberFormat.getIntegerInstance(Locale.US).format(n)
    }
  }

  /** [free]: "Type something else", the answer needs your own words. [note] is a short note under the label. */
  data class Option(val label: String, val note: String?, val free: Boolean)

  /** [say] is the text that goes to the agent. */
  data class Reply(val label: String, val say: String)

  /** One step of the session. Each kind has its own fields, and the others are empty. */
  data class Step(
    /** The number of the step in the session. */
    val n: Int = 0,
    /** "user" (your message), "say" (an answer), "run" (a command), "edit" (a change of a file), "screen" (a window of the agent), and more. */
    val kind: String = "",
    /** The time, in milliseconds since 1970. */
    val t: Long? = null,
    /** The words of a message or an answer, or the text of a window. */
    val text: String? = null,
    /** The command of a run, or of a window. */
    val cmd: String? = null,
    /** The last lines of the output of a run. */
    val out: List<String> = emptyList(),
    /** The run worked. */
    val ok: Boolean? = null,
    /** The file of an edit, and its lines. */
    val file: String? = null,
    val plus: Int = 0,
    val minus: Int = 0,
    val add: List<String> = emptyList(),
    val del: List<String> = emptyList(),
    /** The step has a picture: your photo ([photo] is true then), or a picture of the agent. */
    val image: Boolean = false,
    val photo: Boolean = false,
    /** The picture file of a run, for example a screenshot that a test made. */
    val pic: String? = null,
  ) {
    /** The step has a picture that the chat shows. */
    val hasPicture: Boolean get() = image || photo || pic != null
  }

  val id: String get() = key

  /** The messages of the chat: yours, the answers and the windows. The web page shows the same (`drawChat` in `public/app.js`). */
  val talk: List<Step> get() = steps.filter { it.kind in setOf("say", "user", "screen") }

  /** The last answer of the agent, for "Copy last answer". */
  val lastAnswer: String? get() = steps.lastOrNull { it.kind == "say" }?.text

  /** The folder where the agent works, with ~ for the home folder, as on the web page. */
  val place: String get() = cwd.replace(Regex("^/(Users|home)/[^/]+"), "~")

  companion object {
    /** Reads one agent, or null when a field that the app needs is not there. */
    fun of(e: JsonElement?): Agent? {
      val o = J.obj(e) ?: return null
      val key = J.str(o["key"]) ?: return null
      val kind = J.str(o["kind"]) ?: ""
      // A menu or a reply that the app cannot read makes the agent unreadable, as in the iPhone app: the card would miss its question.
      val menu = if (o["menu"].isMissing()) null else menu(o["menu"]) ?: return null
      val replies = if (o["replies"].isMissing()) emptyList() else J.list(o["replies"])?.map { reply(it) ?: return null } ?: return null
      return Agent(
        key = key, kind = kind, label = J.str(o["label"]) ?: kind, title = J.str(o["title"]) ?: "", folder = J.str(o["folder"]) ?: "",
        cwd = J.str(o["cwd"]) ?: "", group = Group.of(J.str(o["group"])), why = J.str(o["why"]) ?: "", facts = J.str(o["facts"]) ?: "",
        branch = J.str(o["branch"]) ?: "", error = J.str(o["error"]), menu = menu, replies = replies, pinned = J.bool(o["pinned"]) ?: false,
        snoozed = J.bool(o["snoozed"]) ?: false, state = J.str(o["state"]) ?: "",
        // One step that the app cannot read stays out; the others stay.
        steps = J.list(o["steps"])?.mapNotNull(::step) ?: emptyList(), hearts = J.int(o["hearts"]) ?: 0, chats = J.int(o["chats"]) ?: 0,
        computer = J.str(J.obj(o["computer"])?.get("name")),
      )
    }

    private fun JsonElement?.isMissing() = this == null || this is kotlinx.serialization.json.JsonNull

    private fun menu(e: JsonElement?): Menu? {
      val o = J.obj(e) ?: return null
      val sig = J.str(o["sig"]) ?: return null
      val options = if (o["options"].isMissing()) emptyList() else J.list(o["options"])?.map { option(it) ?: return null } ?: return null
      return Menu(
        kind = J.str(o["kind"]) ?: "", title = J.str(o["title"]) ?: "", command = J.str(o["command"]), part = J.bool(o["part"]) ?: false,
        context = J.strs(o["context"]) ?: emptyList(),
        // A part that the app cannot read does not hide the menu: then the card shows less.
        edit = change(o["edit"]), loss = loss(o["loss"]), sig = sig, options = options,
      )
    }

    private fun change(e: JsonElement?): Change? {
      val o = J.obj(e) ?: return null
      return Change(
        file = J.str(o["file"]) ?: return null, add = J.strs(o["add"]) ?: emptyList(), del = J.strs(o["del"]) ?: emptyList(),
        plus = J.int(o["plus"]) ?: 0, minus = J.int(o["minus"]) ?: 0, gone = J.bool(o["gone"]) ?: false, patch = J.bool(o["patch"]) ?: false,
      )
    }

    private fun loss(e: JsonElement?): Loss? {
      val o = J.obj(e) ?: return null
      val files = J.list(o["files"])?.map { f ->
        val fo = J.obj(f) ?: return null
        Loss.File(J.str(fo["file"]) ?: return null, J.int(fo["lines"]), J.int(fo["bytes"]) ?: return null)
      } ?: return null
      return Loss(count = J.int(o["count"]) ?: return null, lines = J.int(o["lines"]) ?: 0, more = J.bool(o["more"]) ?: false, files = files)
    }

    private fun option(e: JsonElement?): Option? {
      val o = J.obj(e) ?: return null
      return Option(label = J.str(o["label"]) ?: return null, note = J.str(o["note"]), free = J.bool(o["free"]) ?: false)
    }

    private fun reply(e: JsonElement?): Reply? {
      val o = J.obj(e) ?: return null
      return Reply(label = J.str(o["label"]) ?: return null, say = J.str(o["say"]) ?: return null)
    }

    internal fun step(e: JsonElement?): Step? {
      val o = J.obj(e) ?: return null
      return Step(
        n = J.int(o["n"]) ?: 0, kind = J.str(o["kind"]) ?: "", t = J.long(o["t"]), text = J.str(o["text"]), cmd = J.str(o["cmd"]),
        out = J.strs(o["out"]) ?: emptyList(), ok = J.bool(o["ok"]), file = J.str(o["file"]), plus = J.int(o["plus"]) ?: 0,
        minus = J.int(o["minus"]) ?: 0, add = J.strs(o["add"]) ?: emptyList(), del = J.strs(o["del"]) ?: emptyList(),
        image = J.bool(o["image"]) ?: false, photo = J.bool(o["photo"]) ?: false, pic = J.str(o["pic"]),
      )
    }
  }
}

/** The agents of the last event. Each event holds the full list, but an agent that did not change comes as `{ "key": "…", "same": true }`. */
data class Feed(val agents: List<Agent> = emptyList(), /** True while TokTok looks for the agents the first time. */ val loading: Boolean = true) {
  sealed class Problem(message: String) : Exception(message) {
    /** The event is not JSON with a list of agents. */
    class NotAnEvent : Problem("not an event")

    /** The event says that an agent did not change, but the app has no copy of it. Connect again for a full list. */
    class UnknownAgent(val key: String) : Problem("no copy of $key")
  }

  /** The feed after the text after `data: ` of one event. One entry that the app cannot read stays out; the others stay. */
  fun take(json: String): Feed {
    val event = J.obj(J.parse(json)) ?: throw Problem.NotAnEvent()
    val entries = J.list(event["agents"]) ?: throw Problem.NotAnEvent()
    val old = agents.associateBy { it.key }
    val next = mutableListOf<Agent>()
    for (entry in entries) {
      val o = entry as? JsonObject ?: continue
      val key = J.str(o["key"])
      if (J.bool(o["same"]) == true && key != null) next.add(old[key] ?: throw Problem.UnknownAgent(key)) else Agent.of(o)?.let(next::add)
    }
    return Feed(next, J.bool(event["loading"]) ?: false)
  }

  companion object {
    /**
     * The order on the screen. The cards that you saw keep their places, in the order that you saw them, and the others follow in the
     * order of need. So an answer does not move the card under your finger, and the next swipe shows the next agent that needs you. The
     * page does the same (`plan` in `public/app.js`). A card of an agent that closed goes away, and so does a snoozed one.
     */
    fun order(seen: List<String>, agents: List<Agent>): List<Agent> {
      val awake = agents.filter { !it.snoozed }
      val byKey = awake.associateBy { it.key }
      val kept = seen.distinct().mapNotNull { byKey[it] }
      val done = kept.map { it.key }.toSet()
      return kept + awake.filter { it.key !in done }
    }
  }
}
