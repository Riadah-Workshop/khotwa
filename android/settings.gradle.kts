// Khotwa for Android: a native Kotlin / Jetpack Compose app, the Android twin of the SwiftUI app in ios/ (docs/ANDROID-APP.md).
pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "Khotwa"
include(":app")
