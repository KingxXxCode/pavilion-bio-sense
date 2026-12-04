import 'dart:io';
import 'dart:math';
import 'dart:ui';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:google_mlkit_face_detection/google_mlkit_face_detection.dart';
import 'package:google_mlkit_object_detection/google_mlkit_object_detection.dart';

import '../../domain/models/booth_models.dart';

class CameraDetectionFrameResult {
  const CameraDetectionFrameResult({
    required this.subjects,
    required this.boxes,
  });

  final List<BoothSubject> subjects;
  final List<DetectedBox> boxes;
}

class _TrackedCameraPerson {
  _TrackedCameraPerson({
    required this.key,
    required this.displayIndex,
    required this.x,
    required this.y,
    required this.baseHr,
    required this.baseRr,
    required this.lastSeenMs,
    required this.left,
    required this.top,
    required this.right,
    required this.bottom,
  });

  final String key;
  final int displayIndex;
  double x;
  double y;
  double baseHr;
  double baseRr;
  int lastSeenMs;
  double left;
  double top;
  double right;
  double bottom;
}

/// Real-time on-device ML Kit multi-person detector that turns live camera frames
/// into smoothed booth (x, y) coordinates and realistic simulated HR/RR vitals.
class CameraDetectorService {
  FaceDetector? _faceDetector;
  ObjectDetector? _objectDetector;
  bool _isBusy = false;
  int _nextDisplayIndex = 1;
  final Random _rng = Random();
  final Map<String, _TrackedCameraPerson> _tracks = {};

  void _ensureDetectors() {
    _faceDetector ??= FaceDetector(
      options: FaceDetectorOptions(
        enableTracking: true,
        performanceMode: FaceDetectorMode.fast,
        minFaceSize: 0.06,
      ),
    );
    _objectDetector ??= ObjectDetector(
      options: ObjectDetectorOptions(
        mode: DetectionMode.stream,
        classifyObjects: false,
        multipleObjects: true,
      ),
    );
  }

  void resetTracks() {
    _tracks.clear();
    _nextDisplayIndex = 1;
  }

  Future<CameraDetectionFrameResult?> processFrame({
    required CameraImage image,
    required CameraDescription camera,
    required CameraDetectorType detectorType,
    required VitalProfile vitalProfile,
    required bool mirrorX,
  }) async {
    if (kIsWeb || !(Platform.isAndroid || Platform.isIOS)) return null;
    if (_isBusy) return null;
    _isBusy = true;

    try {
      _ensureDetectors();
      final inputImage = _buildInputImage(image, camera);
      if (inputImage == null) return null;

      final bool isRotated =
          camera.sensorOrientation == 90 || camera.sensorOrientation == 270;
      final double frameW =
          (isRotated ? image.height : image.width).toDouble();
      final double frameH =
          (isRotated ? image.width : image.height).toDouble();

      final rawDetections = <_RawDet>[];

      if (detectorType == CameraDetectorType.faces) {
        final faces = await _faceDetector!.processImage(inputImage);
        for (int i = 0; i < faces.length; i++) {
          final f = faces[i];
          final tid = f.trackingId != null ? 'f_${f.trackingId}' : 'f_slot_$i';
          rawDetections.add(_RawDet(key: tid, rect: f.boundingBox));
        }
      } else {
        final objects = await _objectDetector!.processImage(inputImage);
        for (int i = 0; i < objects.length; i++) {
          final obj = objects[i];
          // Filter out tiny background artifacts
          final areaRatio =
              (obj.boundingBox.width * obj.boundingBox.height) /
              max(1.0, frameW * frameH);
          if (areaRatio < 0.015) continue;
          final tid =
              obj.trackingId != null ? 'o_${obj.trackingId}' : 'o_slot_$i';
          rawDetections.add(_RawDet(key: tid, rect: obj.boundingBox));
        }
      }

      final nowMs = DateTime.now().millisecondsSinceEpoch;
      final isFrontCamera = camera.lensDirection == CameraLensDirection.front;

      for (final det in rawDetections) {
        double normLeft = (det.rect.left / frameW).clamp(0.0, 1.0);
        double normRight = (det.rect.right / frameW).clamp(0.0, 1.0);
        final double normTop = (det.rect.top / frameH).clamp(0.0, 1.0);
        final double normBottom = (det.rect.bottom / frameH).clamp(0.0, 1.0);

        if (isFrontCamera) {
          final swappedLeft = 1.0 - normRight;
          final swappedRight = 1.0 - normLeft;
          normLeft = swappedLeft;
          normRight = swappedRight;
        }

        final double centerX = (normLeft + normRight) * 0.5;
        final double boothX =
            (mirrorX ? (1.0 - centerX) : centerX).clamp(0.06, 0.94);

        // Estimate booth depth Y from apparent bounding box height:
        // Larger box -> closer to camera (near front entrance, higher Y).
        // Smaller box -> deeper inside booth (closer to rear tables, lower Y).
        final double boxHeightNorm = (normBottom - normTop).clamp(0.04, 0.95);
        final double depthNorm = detectorType == CameraDetectorType.faces
            ? ((boxHeightNorm - 0.08) / 0.34).clamp(0.0, 1.0)
            : ((boxHeightNorm - 0.18) / 0.58).clamp(0.0, 1.0);
        final double boothY = (0.14 + depthNorm * 0.74).clamp(0.10, 0.90);

        final existing = _tracks[det.key];
        if (existing != null) {
          // Smooth exponential moving average so 3D holograms glide fluidly
          existing.x = existing.x * 0.65 + boothX * 0.35;
          existing.y = existing.y * 0.65 + boothY * 0.35;
          existing.left = existing.left * 0.55 + normLeft * 0.45;
          existing.top = existing.top * 0.55 + normTop * 0.45;
          existing.right = existing.right * 0.55 + normRight * 0.45;
          existing.bottom = existing.bottom * 0.55 + normBottom * 0.45;
          existing.lastSeenMs = nowMs;
        } else {
          final vitals = _sampleVitals(vitalProfile);
          _tracks[det.key] = _TrackedCameraPerson(
            key: det.key,
            displayIndex: _nextDisplayIndex++,
            x: boothX,
            y: boothY,
            baseHr: vitals.$1,
            baseRr: vitals.$2,
            lastSeenMs: nowMs,
            left: normLeft,
            top: normTop,
            right: normRight,
            bottom: normBottom,
          );
        }
      }

      // Grace window of 1.4s so quick blinks or turns don't cause flicker
      _tracks.removeWhere((_, track) => nowMs - track.lastSeenMs > 1400);

      final tSec = nowMs / 1000.0;
      final sortedTracks = _tracks.values.toList()
        ..sort((a, b) => a.displayIndex.compareTo(b.displayIndex));

      final subjects = <BoothSubject>[];
      final boxes = <DetectedBox>[];

      for (int i = 0; i < sortedTracks.length; i++) {
        final tr = sortedTracks[i];
        final hr = (tr.baseHr + sin(tSec * 0.45 + tr.displayIndex * 1.7) * 2.2)
            .clamp(48.0, 165.0);
        final rr = (tr.baseRr + cos(tSec * 0.28 + tr.displayIndex * 1.1) * 1.1)
            .clamp(8.0, 36.0);
        final label = 'Visitor ${i + 1}';

        subjects.add(
          BoothSubject(
            id: 'cam_${tr.key}',
            label: label,
            x: tr.x,
            y: tr.y,
            heartRate: hr,
            respirationRate: rr,
            confidence: 0.94,
          ),
        );

        boxes.add(
          DetectedBox(
            subjectId: 'cam_${tr.key}',
            label: label,
            left: tr.left,
            top: tr.top,
            right: tr.right,
            bottom: tr.bottom,
            heartRate: hr.round(),
            respirationRate: rr.round(),
          ),
        );
      }

      return CameraDetectionFrameResult(subjects: subjects, boxes: boxes);
    } catch (_) {
      return null;
    } finally {
      _isBusy = false;
    }
  }

  (double, double) _sampleVitals(VitalProfile profile) {
    switch (profile) {
      case VitalProfile.calm:
        return (58 + _rng.nextDouble() * 11, 11 + _rng.nextDouble() * 3.5);
      case VitalProfile.normal:
        return (68 + _rng.nextDouble() * 14, 13 + _rng.nextDouble() * 4.5);
      case VitalProfile.elevated:
        return (108 + _rng.nextDouble() * 26, 22 + _rng.nextDouble() * 7.5);
      case VitalProfile.mixed:
        final roll = _rng.nextDouble();
        if (roll < 0.28) {
          return (60 + _rng.nextDouble() * 9, 12 + _rng.nextDouble() * 3);
        } else if (roll < 0.78) {
          return (70 + _rng.nextDouble() * 16, 14 + _rng.nextDouble() * 4.5);
        } else {
          return (98 + _rng.nextDouble() * 24, 20 + _rng.nextDouble() * 6.5);
        }
    }
  }

  InputImage? _buildInputImage(CameraImage image, CameraDescription camera) {
    final rotation = InputImageRotationValue.fromRawValue(
      camera.sensorOrientation,
    );
    if (rotation == null) return null;

    if (Platform.isIOS) {
      if (image.planes.isEmpty) return null;
      final plane = image.planes.first;
      return InputImage.fromBytes(
        bytes: plane.bytes,
        metadata: InputImageMetadata(
          size: Size(image.width.toDouble(), image.height.toDouble()),
          rotation: rotation,
          format: InputImageFormat.bgra8888,
          bytesPerRow: plane.bytesPerRow,
        ),
      );
    }

    // Android: handle NV21 directly OR convert YUV_420_888 (CameraX) into NV21 bytes
    final format = InputImageFormatValue.fromRawValue(image.format.raw);
    if (format == InputImageFormat.nv21 && image.planes.length == 1) {
      return InputImage.fromBytes(
        bytes: image.planes.first.bytes,
        metadata: InputImageMetadata(
          size: Size(image.width.toDouble(), image.height.toDouble()),
          rotation: rotation,
          format: InputImageFormat.nv21,
          bytesPerRow: image.planes.first.bytesPerRow,
        ),
      );
    }

    if (image.planes.length >= 3) {
      final nv21Bytes = _convertYuv420ToNv21(image);
      return InputImage.fromBytes(
        bytes: nv21Bytes,
        metadata: InputImageMetadata(
          size: Size(image.width.toDouble(), image.height.toDouble()),
          rotation: rotation,
          format: InputImageFormat.nv21,
          bytesPerRow: image.width,
        ),
      );
    }

    return null;
  }

  Uint8List _convertYuv420ToNv21(CameraImage image) {
    final int width = image.width;
    final int height = image.height;
    final int ySize = width * height;
    final int uvSize = width * height ~/ 2;
    final Uint8List out = Uint8List(ySize + uvSize);

    final Plane yPlane = image.planes[0];
    final Plane uPlane = image.planes[1];
    final Plane vPlane = image.planes[2];

    final Uint8List yBytes = yPlane.bytes;
    final Uint8List uBytes = uPlane.bytes;
    final Uint8List vBytes = vPlane.bytes;

    // Copy Y plane stripping row padding
    int outOffset = 0;
    for (int row = 0; row < height; row++) {
      final int rowStart = row * yPlane.bytesPerRow;
      out.setRange(outOffset, outOffset + width, yBytes, rowStart);
      outOffset += width;
    }

    // Interleave VU for NV21
    final int uvRowStride = uPlane.bytesPerRow;
    final int uvPixelStride = uPlane.bytesPerPixel ?? 1;
    final int halfH = height ~/ 2;
    final int halfW = width ~/ 2;

    for (int row = 0; row < halfH; row++) {
      for (int col = 0; col < halfW; col++) {
        final int uvIndex = row * uvRowStride + col * uvPixelStride;
        if (uvIndex < vBytes.length && uvIndex < uBytes.length) {
          out[outOffset++] = vBytes[uvIndex];
          out[outOffset++] = uBytes[uvIndex];
        }
      }
    }

    return out;
  }

  Future<void> dispose() async {
    await _faceDetector?.close();
    await _objectDetector?.close();
    _faceDetector = null;
    _objectDetector = null;
  }
}

class _RawDet {
  const _RawDet({required this.key, required this.rect});
  final String key;
  final Rect rect;
}
