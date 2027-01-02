// The code that the app shares with its tests: pairing, signed requests, the feed and the demo. It has no screens, so plain JVM tests check it.
plugins { id("org.jetbrains.kotlin.jvm") }

kotlin {
  jvmToolchain(17)
  compilerOptions { allWarningsAsErrors.set(true) }
}

dependencies {
  implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
  implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
  testImplementation(kotlin("test"))
  testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.11.0")
}

tasks.test {
  useJUnitPlatform()
  // The cases that the server and each app must agree on.
  systemProperty("toktok.vectors", rootProject.projectDir.resolve("../test/vectors").canonicalPath)
  testLogging { events("failed"); exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL }
}
