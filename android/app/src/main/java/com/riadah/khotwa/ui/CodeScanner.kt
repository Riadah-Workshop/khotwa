package com.riadah.khotwa.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.CameraAlt
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.riadah.khotwa.core.LocalLang
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Why the camera could not start. */
enum class ScannerProblem { DENIED, UNAVAILABLE }

private fun hasCameraPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED

/**
 * The camera, reading one QR code (with `studentCard`, the card's Code 128; with `products`, a product barcode: EAN-13, EAN-8, UPC-A, UPC-E, Code 128, Code 39) and handing its
 * text over once (CodeScannerView.swift). CameraX shows the picture; ML Kit's on-phone model reads the codes. The camera permission is asked
 * the first time; a refusal is reported as [ScannerProblem.DENIED], a phone without a usable camera as [ScannerProblem.UNAVAILABLE].
 */
@Composable
fun CodeScannerView(
    onCode: (String) -> Unit,
    onProblem: (ScannerProblem) -> Unit,
    modifier: Modifier = Modifier,
    products: Boolean = false,
    studentCard: Boolean = false,
) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val haptics = LocalHapticFeedback.current
    val currentOnCode by rememberUpdatedState(onCode)
    val currentOnProblem by rememberUpdatedState(onProblem)
    var granted by remember { mutableStateOf(hasCameraPermission(context)) }
    val finished = remember { AtomicBoolean(false) }

    val askPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { allowed ->
        granted = allowed
        if (!allowed) currentOnProblem(ScannerProblem.DENIED)
    }
    LaunchedEffect(Unit) {
        if (!granted) askPermission.launch(Manifest.permission.CAMERA)
    }

    val previewView = remember {
        PreviewView(context).apply {
            scaleType = PreviewView.ScaleType.FILL_CENTER
            // A TextureView: it draws correctly inside Compose and inside a full-screen dialog.
            implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        }
    }

    Box(modifier.background(Color.Black)) {
        AndroidView(factory = { previewView }, modifier = Modifier.fillMaxSize())
    }

    if (granted) {
        DisposableEffect(lifecycleOwner, products, studentCard) {
            val mainExecutor = ContextCompat.getMainExecutor(context)
            val analysisExecutor = Executors.newSingleThreadExecutor()
            val formats = if (studentCard) {
                // The student's card carries a Code 128 barcode (ScanScreen.swift scans `.code128` only).
                BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_CODE_128).build()
            } else if (products) {
                BarcodeScannerOptions.Builder().setBarcodeFormats(
                    Barcode.FORMAT_EAN_13,
                    Barcode.FORMAT_EAN_8,
                    Barcode.FORMAT_UPC_A,
                    Barcode.FORMAT_UPC_E,
                    Barcode.FORMAT_CODE_128,
                    Barcode.FORMAT_CODE_39,
                ).build()
            } else {
                BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
            }
            val scanner = BarcodeScanning.getClient(formats)
            val preview = Preview.Builder().build()
            val analysis = ImageAnalysis.Builder()
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                .build()
            var provider: ProcessCameraProvider? = null
            var disposed = false

            analysis.setAnalyzer(analysisExecutor) { image ->
                if (finished.get()) {
                    image.close()
                    return@setAnalyzer
                }
                val bitmap = try {
                    image.toBitmap()
                } catch (error: Exception) {
                    null
                }
                val rotation = image.imageInfo.rotationDegrees
                image.close()
                if (bitmap == null) return@setAnalyzer
                scanner.process(InputImage.fromBitmap(bitmap, rotation))
                    .addOnSuccessListener(mainExecutor) { codes ->
                        val value = codes.firstNotNullOfOrNull { code -> code.rawValue?.takeIf { it.isNotEmpty() } }
                        if (value != null && !disposed && finished.compareAndSet(false, true)) {
                            haptics.performHapticFeedback(HapticFeedbackType.LongPress)
                            provider?.unbind(preview, analysis)
                            currentOnCode(value)
                        }
                    }
            }

            val future = ProcessCameraProvider.getInstance(context)
            future.addListener({
                if (disposed) return@addListener
                val cameras = try {
                    future.get()
                } catch (error: Exception) {
                    null
                }
                if (cameras == null) {
                    currentOnProblem(ScannerProblem.UNAVAILABLE)
                    return@addListener
                }
                provider = cameras
                val selector = when {
                    hasCamera(cameras, CameraSelector.DEFAULT_BACK_CAMERA) -> CameraSelector.DEFAULT_BACK_CAMERA
                    hasCamera(cameras, CameraSelector.DEFAULT_FRONT_CAMERA) -> CameraSelector.DEFAULT_FRONT_CAMERA
                    else -> null
                }
                if (selector == null) {
                    currentOnProblem(ScannerProblem.UNAVAILABLE)
                    return@addListener
                }
                try {
                    preview.setSurfaceProvider(previewView.surfaceProvider)
                    cameras.unbind(preview, analysis)
                    cameras.bindToLifecycle(lifecycleOwner, selector, preview, analysis)
                } catch (error: Exception) {
                    currentOnProblem(ScannerProblem.UNAVAILABLE)
                }
            }, mainExecutor)

            onDispose {
                disposed = true
                provider?.unbind(preview, analysis)
                analysis.clearAnalyzer()
                analysisExecutor.shutdown()
                scanner.close()
            }
        }
    }
}

private fun hasCamera(provider: ProcessCameraProvider, selector: CameraSelector): Boolean =
    try {
        provider.hasCamera(selector)
    } catch (error: Exception) {
        false
    }

/**
 * The scanner as a full-screen sheet: the camera, a frame to aim with, and a way out (ScannerSheet in CodeScanner.swift). Show it inside
 * [FullSheet]; it closes itself (LocalSheetClose) when a code is read, then hands the code over.
 */
@Composable
fun ScannerSheet(title: String, products: Boolean = false, onCode: (String) -> Unit) {
    val lang = LocalLang.current
    val context = LocalContext.current
    val close = LocalSheetClose.current
    var problem by remember { mutableStateOf<ScannerProblem?>(null) }

    Box(Modifier.fillMaxSize().background(Color.Black)) {
        val shown = problem
        if (shown == null) {
            CodeScannerView(
                onCode = { code ->
                    close?.invoke()
                    onCode(code)
                },
                onProblem = { problem = it },
                modifier = Modifier.fillMaxSize(),
                products = products,
            )
            Box(
                Modifier
                    .align(Alignment.Center)
                    .size(250.dp)
                    .border(3.dp, Color.White.copy(alpha = 0.9f), RoundedCornerShape(24.dp)),
            )
        } else {
            Column(
                Modifier.align(Alignment.Center).padding(30.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Icon(Icons.Rounded.CameraAlt, contentDescription = null, tint = Color.White, modifier = Modifier.size(40.dp))
                Text(
                    if (shown == ScannerProblem.DENIED) {
                        lang.t(
                            "الكاميرا غير مسموحة لتطبيق خطوة. فعّلها من الإعدادات، أو اكتب الرمز يدويًا.",
                            "The camera is not allowed for Khotwa. Turn it on in Settings, or type the code by hand.",
                        )
                    } else {
                        lang.t("لا تتوفر كاميرا على هذا الجهاز. اكتب الرمز يدويًا.", "This device has no camera. Type the code by hand.")
                    },
                    style = Type.body,
                    color = Color.White,
                    textAlign = TextAlign.Center,
                )
                if (shown == ScannerProblem.DENIED) {
                    SoftButton(lang.t("فتح الإعدادات", "Open Settings"), onClick = {
                        val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
                        runCatching { context.startActivity(intent) }
                    }, tone = Tone.GREEN)
                }
            }
        }
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(title, style = Type.headline, color = Color.White, modifier = Modifier.weight(1f))
            Spacer(Modifier.size(8.dp))
            Text(
                lang.t("إغلاق", "Close"),
                style = Type.headline,
                color = Color.White,
                modifier = Modifier
                    .clip(CircleShape)
                    .background(Color.White.copy(alpha = 0.2f))
                    .clickable { close?.invoke() }
                    .padding(horizontal = 14.dp, vertical = 8.dp),
            )
        }
    }
}
