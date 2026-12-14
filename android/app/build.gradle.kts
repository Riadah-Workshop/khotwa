import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("org.jetbrains.kotlin.plugin.serialization")
}

// Push notifications need the Firebase settings file of the owner's Firebase project. Without it the app builds and works, with push off.
if (file("google-services.json").exists()) {
    apply(plugin = "com.google.gms.google-services")
}

// The app's version follows ios/project.yml: the same MARKETING_VERSION is shown to people; the version code is a whole number Google Play
// needs to grow with every upload (CI passes the run number, KHOTWA_VERSION_CODE).
val khotwaVersion = "1.0.0"
val khotwaVersionCode = (System.getenv("KHOTWA_VERSION_CODE") ?: "1").toIntOrNull() ?: 1
// The school platform the app talks to: only the host, never typed by the user (ios/project.yml has the same KHOTWA_HOST).
val khotwaHost = (System.getenv("KHOTWA_HOST") ?: "khotwa-ksa.com").trim()

// The upload key that signs a Google Play build. It lives only in GitHub secrets (docs/ANDROID-APP.md); without it a release build is unsigned.
val keystoreFile = System.getenv("KHOTWA_UPLOAD_KEYSTORE")?.let { file(it) }
val keystoreProps = Properties().apply {
    val local = rootProject.file("keystore.properties")
    if (local.exists()) local.inputStream().use { load(it) }
}

android {
    namespace = "com.riadah.khotwa"
    compileSdk = 36

    defaultConfig {
        // Permanent once the app is on Google Play; the same id as the iPhone app (com.riadah.khotwa).
        applicationId = "com.riadah.khotwa"
        minSdk = 26
        targetSdk = 36
        versionCode = khotwaVersionCode
        versionName = khotwaVersion
        buildConfigField("String", "KHOTWA_HOST", "\"$khotwaHost\"")
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        if (keystoreFile != null && keystoreFile.exists()) {
            create("upload") {
                storeFile = keystoreFile
                storePassword = System.getenv("KHOTWA_UPLOAD_STORE_PASSWORD") ?: keystoreProps.getProperty("storePassword")
                keyAlias = System.getenv("KHOTWA_UPLOAD_KEY_ALIAS") ?: keystoreProps.getProperty("keyAlias")
                keyPassword = System.getenv("KHOTWA_UPLOAD_KEY_PASSWORD") ?: keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfigs.findByName("upload")?.let { signingConfig = it }
        }
        debug {
            // A test build installs next to the store one, so a tester can keep both.
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    packaging {
        resources.excludes += setOf("/META-INF/{AL2.0,LGPL2.1}", "/META-INF/versions/9/OSGI-INF/MANIFEST.MF")
    }

    testOptions {
        unitTests.isReturnDefaultValues = true
    }

    lint {
        // Arabic text is the default language here; the English is written inline next to it (LanguageStore.t), as on iOS.
        disable += setOf("MissingTranslation", "SetTextI18n")
        abortOnError = true
        checkReleaseBuilds = false
    }
}

kotlin {
    jvmToolchain(17)
}

dependencies {
    val composeBom = platform("androidx.compose:compose-bom:2025.07.00")
    implementation(composeBom)
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    debugImplementation("androidx.compose.ui:ui-tooling")

    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.activity:activity-compose:1.10.1")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.9.2")
    implementation("androidx.lifecycle:lifecycle-process:2.9.2")
    implementation("androidx.biometric:biometric:1.1.0")
    implementation("androidx.browser:browser:1.8.0")

    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.2")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")

    // The camera: the student's QR card and product barcodes (ML Kit's on-phone model, no Google Play services needed).
    implementation("androidx.camera:camera-camera2:1.4.2")
    implementation("androidx.camera:camera-lifecycle:1.4.2")
    implementation("androidx.camera:camera-view:1.4.2")
    implementation("com.google.mlkit:barcode-scanning:17.3.0")

    // Push notifications for parents (docs/PUSH-NOTIFICATIONS.md). Off until the owner's google-services.json is supplied.
    implementation(platform("com.google.firebase:firebase-bom:33.16.0"))
    implementation("com.google.firebase:firebase-messaging")

    testImplementation("junit:junit:4.13.2")
    testImplementation("org.jetbrains.kotlinx:kotlinx-coroutines-test:1.10.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
