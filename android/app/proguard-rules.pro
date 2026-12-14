# kotlinx.serialization: keep the generated serializers of the server's answers (core/Models.kt and the feature models).
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.**
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.riadah.khotwa.**$$serializer { *; }
-keepclassmembers class com.riadah.khotwa.** { *** Companion; }
-keepclasseswithmembers class com.riadah.khotwa.** { kotlinx.serialization.KSerializer serializer(...); }
# OkHttp
-dontwarn okhttp3.internal.platform.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
