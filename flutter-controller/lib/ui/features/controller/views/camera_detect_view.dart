import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'package:booth_vitals_controller/data/services/camera_detector_service.dart';
import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/core/app_theme.dart';
import '../view_models/booth_controller_view_model.dart';
import 'web_camera_surface.dart';

class CameraDetectView extends StatefulWidget {
  const CameraDetectView({super.key, required this.viewModel});

  final BoothControllerViewModel viewModel;

  @override
  State<CameraDetectView> createState() => _CameraDetectViewState();
}

class _CameraDetectViewState extends State<CameraDetectView> {
  final CameraDetectorService _detectorService = CameraDetectorService();

  List<CameraDescription> _cameras = const [];
  CameraController? _controller;
  int _cameraIndex = 0;
  bool _initializing = true;
  String? _errorMessage;

  // Web camera state (TensorFlow.js COCO-SSD full-body person AI)
  bool _webUseFrontCamera = false;
  String _webStatusText = 'Starting browser camera & Person AI...';

  bool get _isMobileNative =>
      !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  @override
  void initState() {
    super.initState();
    if (!kIsWeb) {
      _initNativeCamera();
    } else {
      _initializing = false;
    }
  }

  Future<void> _initNativeCamera({int? preferredIndex}) async {
    if (!_isMobileNative) {
      setState(() {
        _initializing = false;
        _errorMessage =
            'Live camera person detection runs on Android, iOS, and Web browsers over HTTPS.';
      });
      return;
    }

    setState(() {
      _initializing = true;
      _errorMessage = null;
    });

    try {
      if (_cameras.isEmpty) {
        _cameras = await availableCameras();
      }
      if (_cameras.isEmpty) {
        setState(() {
          _initializing = false;
          _errorMessage = 'No camera found on this device.';
        });
        return;
      }

      if (preferredIndex != null) {
        _cameraIndex = preferredIndex % _cameras.length;
      } else {
        final backIdx = _cameras.indexWhere(
          (c) => c.lensDirection == CameraLensDirection.back,
        );
        _cameraIndex = backIdx >= 0 ? backIdx : 0;
      }

      await _stopController();

      final camera = _cameras[_cameraIndex];
      final controller = CameraController(
        camera,
        ResolutionPreset.medium,
        enableAudio: false,
        imageFormatGroup: Platform.isAndroid
            ? ImageFormatGroup.nv21
            : ImageFormatGroup.bgra8888,
      );

      await controller.initialize();
      if (!mounted) {
        await controller.dispose();
        return;
      }

      _controller = controller;
      _detectorService.resetTracks();

      await controller.startImageStream((CameraImage image) async {
        final result = await _detectorService.processFrame(
          image: image,
          camera: camera,
          detectorType: widget.viewModel.detectorType,
          vitalProfile: widget.viewModel.cameraVitalProfile,
          mirrorX: widget.viewModel.mirrorCameraX,
        );
        if (result != null && mounted) {
          widget.viewModel.updateCameraDetections(
            result.subjects,
            result.boxes,
          );
        }
      });

      if (mounted) {
        setState(() {
          _initializing = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _initializing = false;
          _errorMessage =
              'Unable to open camera (${e.toString()}). Check camera permission in device settings.';
        });
      }
    }
  }

  Future<void> _stopController() async {
    final ctrl = _controller;
    _controller = null;
    if (ctrl != null) {
      try {
        if (ctrl.value.isStreamingImages) {
          await ctrl.stopImageStream();
        }
      } catch (_) {}
      try {
        await ctrl.dispose();
      } catch (_) {}
    }
  }

  @override
  void dispose() {
    _stopController();
    _detectorService.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final vm = widget.viewModel;
    final detectedCount = vm.cameraSubjects.length;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          // Live Camera Viewport with futuristic corner-bracket detections
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: Container(
                decoration: BoxDecoration(
                  color: const Color(0xFF0A0E16),
                  border: Border.all(color: AppColors.hairline),
                  borderRadius: BorderRadius.circular(18),
                ),
                child: kIsWeb
                    ? _buildWebCamera(vm)
                    : _buildNativeCameraSurface(vm),
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Live status bar + Broadcast & Flip controls
          Card(
            margin: EdgeInsets.zero,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Container(
                        width: 10,
                        height: 10,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: vm.cameraBroadcastActive
                              ? AppColors.mint
                              : AppColors.amber,
                        ),
                      ),
                      const SizedBox(width: 8),
                      Text(
                        detectedCount == 1
                            ? '1 person tracked'
                            : '$detectedCount people tracked',
                        style: const TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      const Spacer(),
                      FilledButton.tonalIcon(
                        style: FilledButton.styleFrom(
                          backgroundColor: vm.cameraBroadcastActive
                              ? AppColors.mint.withValues(alpha: 0.18)
                              : AppColors.amber.withValues(alpha: 0.18),
                          foregroundColor: vm.cameraBroadcastActive
                              ? AppColors.mint
                              : AppColors.amber,
                        ),
                        onPressed: vm.toggleCameraBroadcast,
                        icon: Icon(
                          vm.cameraBroadcastActive
                              ? Icons.podcasts_rounded
                              : Icons.pause_rounded,
                          size: 18,
                        ),
                        label: Text(
                          vm.cameraBroadcastActive ? 'Live MQTT' : 'Paused',
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),

                  // Detector selector & camera mirror/flip controls
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      if (!kIsWeb) ...[
                        ChoiceChip(
                          label: const Text('Face / Head Lock'),
                          selected: vm.detectorType == CameraDetectorType.faces,
                          selectedColor: AppColors.cyan.withValues(alpha: 0.2),
                          onSelected: (_) {
                            _detectorService.resetTracks();
                            vm.setDetectorType(CameraDetectorType.faces);
                          },
                        ),
                        ChoiceChip(
                          label: const Text('Full Body / Motion'),
                          selected:
                              vm.detectorType == CameraDetectorType.objects,
                          selectedColor: AppColors.cyan.withValues(alpha: 0.2),
                          onSelected: (_) {
                            _detectorService.resetTracks();
                            vm.setDetectorType(CameraDetectorType.objects);
                          },
                        ),
                      ],
                      FilterChip(
                        label: const Text('Mirror L/R'),
                        selected: vm.mirrorCameraX,
                        selectedColor: AppColors.cyan.withValues(alpha: 0.18),
                        onSelected: (_) => vm.toggleMirrorCameraX(),
                      ),
                      if (kIsWeb)
                        ActionChip(
                          avatar: const Icon(
                            Icons.cameraswitch_rounded,
                            size: 16,
                          ),
                          label: Text(_webUseFrontCamera ? 'Rear Cam' : 'Front Cam'),
                          onPressed: () {
                            setState(() {
                              _webUseFrontCamera = !_webUseFrontCamera;
                            });
                          },
                        )
                      else if (_cameras.length > 1)
                        ActionChip(
                          avatar: const Icon(
                            Icons.cameraswitch_rounded,
                            size: 16,
                          ),
                          label: const Text('Flip'),
                          onPressed: () =>
                              _initNativeCamera(preferredIndex: _cameraIndex + 1),
                        ),
                    ],
                  ),
                  const SizedBox(height: 10),

                  // Synthetic Vitals Profile selector for detected people
                  Row(
                    children: [
                      const Text(
                        'Vitals:',
                        style: TextStyle(fontSize: 12, color: AppColors.slate),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            children: [
                              for (final p in const [
                                (VitalProfile.mixed, 'Mixed Realistic'),
                                (VitalProfile.calm, 'Calm'),
                                (VitalProfile.normal, 'Normal'),
                                (VitalProfile.elevated, 'Elevated'),
                              ])
                                Padding(
                                  padding: const EdgeInsets.only(right: 6),
                                  child: ChoiceChip(
                                    label: Text(p.$2),
                                    selected: vm.cameraVitalProfile == p.$1,
                                    selectedColor:
                                        AppColors.mint.withValues(alpha: 0.18),
                                    onSelected: (_) {
                                      _detectorService.resetTracks();
                                      vm.setCameraVitalProfile(p.$1);
                                    },
                                  ),
                                ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildWebCamera(BoothControllerViewModel vm) {
    return Stack(
      fit: StackFit.expand,
      children: [
        buildWebCameraSurface(
          viewModel: vm,
          useFrontCamera: _webUseFrontCamera,
          onStatusText: (text) {
            if (mounted && text != _webStatusText) {
              setState(() => _webStatusText = text);
            }
          },
        ),
        Positioned(
          top: 12,
          left: 12,
          right: 12,
          child: Align(
            alignment: Alignment.topLeft,
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
              decoration: BoxDecoration(
                color: Colors.black.withValues(alpha: 0.68),
                borderRadius: BorderRadius.circular(8),
                border: Border.all(color: AppColors.hairline),
              ),
              child: Text(
                _webStatusText,
                style: const TextStyle(
                  fontSize: 11.5,
                  color: AppColors.cyan,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildNativeCameraSurface(BoothControllerViewModel vm) {
    if (_initializing) {
      return const Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            CircularProgressIndicator(color: AppColors.cyan),
            SizedBox(height: 12),
            Text(
              'Starting vision sensor...',
              style: TextStyle(color: AppColors.slate),
            ),
          ],
        ),
      );
    }

    if (_errorMessage != null ||
        _controller == null ||
        !_controller!.value.isInitialized) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(Icons.videocam_off_rounded,
                  size: 44, color: AppColors.slate),
              const SizedBox(height: 12),
              Text(
                _errorMessage ?? 'Camera preview unavailable.',
                textAlign: TextAlign.center,
                style: const TextStyle(color: AppColors.slate, height: 1.45),
              ),
              if (_isMobileNative) ...[
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: _initNativeCamera,
                  child: const Text('Retry Camera'),
                ),
              ],
            ],
          ),
        ),
      );
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        FittedBox(
          fit: BoxFit.cover,
          child: SizedBox(
            width: _controller!.value.previewSize?.height ?? 720,
            height: _controller!.value.previewSize?.width ?? 1280,
            child: CameraPreview(_controller!),
          ),
        ),
        CustomPaint(
          painter: _DetectionOverlayPainter(boxes: vm.detectedBoxes),
        ),
        Positioned(
          top: 12,
          left: 12,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            decoration: BoxDecoration(
              color: Colors.black.withValues(alpha: 0.62),
              borderRadius: BorderRadius.circular(8),
              border: Border.all(color: AppColors.hairline),
            ),
            child: Text(
              vm.detectorType == CameraDetectorType.faces
                  ? 'ML Kit Multi-Face Tracker'
                  : 'ML Kit Multi-Object Tracker',
              style: const TextStyle(
                fontSize: 11.5,
                color: AppColors.cyan,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _DetectionOverlayPainter extends CustomPainter {
  const _DetectionOverlayPainter({required this.boxes});

  final List<DetectedBox> boxes;

  @override
  void paint(Canvas canvas, Size size) {
    for (final box in boxes) {
      final rect = Rect.fromLTRB(
        box.left * size.width,
        box.top * size.height,
        box.right * size.width,
        box.bottom * size.height,
      );
      final accent = AppColors.forHeartRate(box.heartRate.toDouble());

      canvas.drawRect(rect, Paint()..color = accent.withValues(alpha: 0.08));

      final bracketPaint = Paint()
        ..color = accent
        ..strokeWidth = 2.6
        ..style = PaintingStyle.stroke;
      final cLen = (rect.shortestSide * 0.24).clamp(12.0, 28.0);

      canvas.drawLine(rect.topLeft, rect.topLeft + Offset(cLen, 0), bracketPaint);
      canvas.drawLine(rect.topLeft, rect.topLeft + Offset(0, cLen), bracketPaint);
      canvas.drawLine(rect.topRight, rect.topRight - Offset(cLen, 0), bracketPaint);
      canvas.drawLine(rect.topRight, rect.topRight + Offset(0, cLen), bracketPaint);
      canvas.drawLine(rect.bottomLeft, rect.bottomLeft + Offset(cLen, 0), bracketPaint);
      canvas.drawLine(rect.bottomLeft, rect.bottomLeft - Offset(0, cLen), bracketPaint);
      canvas.drawLine(rect.bottomRight, rect.bottomRight - Offset(cLen, 0), bracketPaint);
      canvas.drawLine(rect.bottomRight, rect.bottomRight - Offset(0, cLen), bracketPaint);

      final tagText =
          '${box.label}  ${box.heartRate} bpm  ${box.respirationRate} rpm';
      final tp = TextPainter(
        text: TextSpan(
          text: tagText,
          style: const TextStyle(
            color: AppColors.alabaster,
            fontSize: 11.5,
            fontWeight: FontWeight.w600,
          ),
        ),
        textDirection: TextDirection.ltr,
      )..layout();

      final pillTop = (rect.top - 26).clamp(6.0, size.height - 28);
      final pillLeft = rect.left.clamp(6.0, size.width - tp.width - 18);
      final pillRect = RRect.fromRectAndRadius(
        Rect.fromLTWH(pillLeft, pillTop, tp.width + 14, 22),
        const Radius.circular(6),
      );
      canvas.drawRRect(
        pillRect,
        Paint()..color = const Color(0xCC090D14),
      );
      canvas.drawRRect(
        pillRect,
        Paint()
          ..style = PaintingStyle.stroke
          ..color = accent.withValues(alpha: 0.75)
          ..strokeWidth = 1.1,
      );
      tp.paint(canvas, Offset(pillLeft + 7, pillTop + 4));
    }
  }

  @override
  bool shouldRepaint(covariant _DetectionOverlayPainter oldDelegate) => true;
}
