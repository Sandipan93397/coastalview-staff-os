import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.google.gms.google-services")
}

val configProps = Properties().apply {
    val configFile = rootProject.file("config.properties")
    if (configFile.exists()) {
        load(configFile.inputStream())
    }
}

val keystoreProps = Properties().apply {
    val keyFile = rootProject.file("keystore.properties")
    if (keyFile.exists()) {
        load(keyFile.inputStream())
    }
}

val debugBaseUrl = configProps.getProperty("DEBUG_BASE_URL", "http://127.0.0.1:5173")
val releaseBaseUrl = configProps.getProperty("RELEASE_BASE_URL", debugBaseUrl)
// Native calls (push registration, heartbeat, alarm claim) go to the API address; default = same as app address.
val debugApiUrl = configProps.getProperty("DEBUG_API_URL", debugBaseUrl)
val releaseApiUrl = configProps.getProperty("RELEASE_API_URL", releaseBaseUrl)
// Optional Cloudflare Access service token (dev tunnel). Kept in gitignored config.properties, debug builds only.
val debugCfId = configProps.getProperty("DEBUG_CF_ACCESS_CLIENT_ID", "")
val debugCfSecret = configProps.getProperty("DEBUG_CF_ACCESS_CLIENT_SECRET", "")

android {
    namespace = "com.coastalview.staff"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.coastalview.staff"
        minSdk = 26
        targetSdk = 34
        versionCode = 2
        versionName = "1.0.2"

        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    signingConfigs {
        create("release") {
            val storeFilePath = keystoreProps.getProperty("storeFile", "../keystore/release.jks")
            val storeFileObj = file(storeFilePath)
            if (storeFileObj.exists()) {
                storeFile = storeFileObj
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        debug {
            isMinifyEnabled = false
            buildConfigField("String", "BASE_URL", "\"$debugBaseUrl\"")
            buildConfigField("String", "API_URL", "\"$debugApiUrl\"")
            buildConfigField("String", "CF_ACCESS_CLIENT_ID", "\"$debugCfId\"")
            buildConfigField("String", "CF_ACCESS_CLIENT_SECRET", "\"$debugCfSecret\"")
            resValue("string", "app_name", "Coastal Staff (Dev)")
        }
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
            buildConfigField("String", "BASE_URL", "\"$releaseBaseUrl\"")
            buildConfigField("String", "API_URL", "\"$releaseApiUrl\"")
            buildConfigField("String", "CF_ACCESS_CLIENT_ID", "\"\"")
            buildConfigField("String", "CF_ACCESS_CLIENT_SECRET", "\"\"")
            resValue("string", "app_name", "Coastal Staff")
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
        ignoreWarnings = true
        checkDependencies = false
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }
}

tasks.matching { it.name.contains("lintVital", ignoreCase = true) }.configureEach {
    enabled = false
}

dependencies {
    implementation("androidx.core:core-ktx:1.12.0")
    implementation("androidx.appcompat:appcompat:1.6.1")
    implementation("com.google.android.material:material:1.11.0")
    implementation("androidx.activity:activity-ktx:1.8.2")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
    implementation("androidx.webkit:webkit:1.10.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.7.3")

    // Firebase Cloud Messaging (FCM)
    implementation(platform("com.google.firebase:firebase-bom:32.7.4"))
    implementation("com.google.firebase:firebase-messaging-ktx")

    // WorkManager for background reliability & heartbeats
    implementation("androidx.work:work-runtime-ktx:2.9.0")

    testImplementation("junit:junit:4.13.2")
}
