import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.kotlin.serialization)
}

// One version for the whole product: the repo-root VERSION file (also read by web/vite.config.ts).
// versionCode = major·10000 + minor·100 + patch, so 2.0.0 → 20000 and it always increases.
val finioVersion: String = rootProject.file("../VERSION").readText().trim()
val finioVersionCode: Int = finioVersion.split(".").map(String::toInt).let { (major, minor, patch) ->
    major * 10_000 + minor * 100 + patch
}

// Release signing comes from android/keystore.properties (gitignored): storeFile, storePassword,
// keyAlias, keyPassword. Without it, assembleRelease still builds — just unsigned.
val keystoreProperties = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.exists()) file.inputStream().use(::load)
}

android {
    namespace = "com.slowatcoding.finio"
    compileSdk {
        version = release(37)
    }

    defaultConfig {
        applicationId = "com.slowatcoding.finio"
        minSdk = 26
        targetSdk = 37
        versionCode = finioVersionCode
        versionName = finioVersion

        // Mirrors web's VITE_API_URL: override with -PfinioApiUrl=https://api.example.com.
        // This is what `release` uses; `debug` and `fast` have their own below.
        val apiUrl = (project.findProperty("finioApiUrl") as String?) ?: "https://api.finio.slowatcoding.com"
        buildConfigField("String", "API_URL", "\"$apiUrl\"")
    }

    signingConfigs {
        create("release") {
            if (keystoreProperties.containsKey("storeFile")) {
                storeFile = rootProject.file(keystoreProperties.getProperty("storeFile"))
                storePassword = keystoreProperties.getProperty("storePassword")
                keyAlias = keystoreProperties.getProperty("keyAlias")
                keyPassword = keystoreProperties.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            optimization {
                enable = true
            }
            proguardFiles("proguard-rules.pro")
            if (keystoreProperties.containsKey("storeFile")) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
        // Development builds talk to the backend on this PC (backend/local/setup.ps1), never the live
        // one. The device reaches it through `adb reverse tcp:8080 tcp:80`.
        getByName("debug") {
            val devApiUrl = (project.findProperty("finioApiUrl") as String?) ?: "http://localhost:8080/finio-api"
            buildConfigField("String", "API_URL", "\"$devApiUrl\"")
        }
        // For trying the app on a phone. Android runs a debuggable app several times slower, so `debug`
        // says nothing about real speed. Same id and key as `debug`: it installs over it, data kept.
        create("fast") {
            initWith(getByName("debug"))
            matchingFallbacks += "debug"
            isDebuggable = false
        }
    }

    // `fast` is `debug` without the flag, component gallery and local backend included.
    sourceSets.getByName("fast") {
        kotlin.directories.add("src/debug/kotlin")
        res.directories.add("src/debug/res")
        manifest.srcFile("src/debug/AndroidManifest.xml")
    }

    buildFeatures {
        compose = true
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":core"))

    val composeBom = platform(libs.androidx.compose.bom)
    implementation(composeBom)
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.ui.graphics)
    implementation(libs.androidx.compose.ui.tooling.preview)
    implementation(libs.androidx.compose.foundation)
    implementation(libs.androidx.compose.material3)
    debugImplementation(libs.androidx.compose.ui.tooling)

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.lifecycle.runtime.compose)
    implementation(libs.androidx.lifecycle.viewmodel.compose)
    implementation(libs.androidx.lifecycle.process)
    implementation(libs.androidx.navigation.compose)

    implementation(libs.kotlinx.serialization.json)
    implementation(libs.kotlinx.coroutines.android)
    implementation(libs.androidx.work.runtime.ktx)
    implementation(libs.androidx.biometric)
    implementation(libs.androidx.fragment.ktx)
    implementation(libs.androidx.documentfile)
    implementation(libs.okhttp)

    testImplementation(libs.junit)
    testImplementation(libs.kotlinx.coroutines.test)
}
