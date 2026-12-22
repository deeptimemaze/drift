plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The app's number comes from the release tag, android-v3 giving 3. A build without a tag is number 1.
val release = (System.getenv("GITHUB_REF_NAME") ?: "").removePrefix("android-v").toIntOrNull() ?: 1

// The signing key comes from GitHub secrets, never from the repo. Without it the build uses a test key,
// and that build can't be updated by a signed one: uninstall it first.
val keyFile = System.getenv("DRIFT_KEYSTORE")?.let { file(it) }?.takeIf { it.exists() }

android {
    namespace = "io.github.deeptimemaze.drift"
    compileSdk = 35

    defaultConfig {
        applicationId = "io.github.deeptimemaze.drift"
        minSdk = 29
        targetSdk = 35
        versionCode = release
        versionName = release.toString()
    }

    signingConfigs {
        if (keyFile != null) create("drift") {
            storeFile = keyFile
            storePassword = System.getenv("DRIFT_KEYSTORE_PASSWORD")
            keyAlias = System.getenv("DRIFT_KEY_ALIAS")
            keyPassword = System.getenv("DRIFT_KEY_PASSWORD")
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("drift") ?: signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("web"))
}

kotlin {
    compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) }
}

dependencies {
    implementation("androidx.webkit:webkit:1.14.0")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
}

// The web app in the repo's top folder is the app's content. It is copied in at each build, so there is one copy to edit.
val copyWeb by tasks.registering(Sync::class) {
    from(rootProject.projectDir.parentFile) {
        include("index.html", "style.css", "*.js", "manifest.webmanifest", "icon*", "vendor/**")
        exclude("sw.js")
    }
    into(layout.buildDirectory.dir("web"))
}
tasks.named("preBuild") { dependsOn(copyWeb) }
