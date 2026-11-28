plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.travelone.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.travelone.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "4.0.0"

        // Update PROD_URL to your deployed Render or Vercel HTTPS URL before building release APK
        buildConfigField("String", "PROD_URL", "\"https://travel-one.onrender.com\"")
        buildConfigField("String", "DEV_URL", "\"http://10.0.2.2:3000\"")
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
    implementation("androidx.swiperefreshlayout:swiperefreshlayout:1.1.0")
}
