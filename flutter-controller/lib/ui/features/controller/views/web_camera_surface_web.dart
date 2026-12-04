import 'dart:convert';
import 'dart:js_interop';
import 'dart:ui_web' as ui_web;

import 'package:flutter/material.dart';
import 'package:web/web.dart' as web;

import 'package:booth_vitals_controller/domain/models/booth_models.dart';
import 'package:booth_vitals_controller/ui/features/controller/view_models/booth_controller_view_model.dart';

@JS('PavilionWebCamera')
external _PavilionWebCameraJs? get _webCamApi;

extension type _PavilionWebCameraJs._(JSObject _) implements JSObject {
  external void start(web.HTMLDivElement container, JSObject options);
  external void stop();
  external void updateOptions(JSObject options);
}

extension type _WebCamOptions._(JSObject _) implements JSObject {
  external factory _WebCamOptions({
    String facingMode,
    bool mirrorX,
    String vitalProfile,
    JSFunction onDetections,
    JSFunction onStatus,
  });
}

extension type _WebCamUpdateOptions._(JSObject _) implements JSObject {
  external factory _WebCamUpdateOptions({
    bool mirrorX,
    String vitalProfile,
  });
}

Widget buildWebCameraSurfaceImpl({
  required BoothControllerViewModel viewModel,
  required bool useFrontCamera,
  required ValueChanged<String> onStatusText,
}) {
  return _WebCameraSurfaceWidget(
    viewModel: viewModel,
    useFrontCamera: useFrontCamera,
    onStatusText: onStatusText,
  );
}

class _WebCameraSurfaceWidget extends StatefulWidget {
  const _WebCameraSurfaceWidget({
    required this.viewModel,
    required this.useFrontCamera,
    required this.onStatusText,
  });

  final BoothControllerViewModel viewModel;
  final bool useFrontCamera;
  final ValueChanged<String> onStatusText;

  @override
  State<_WebCameraSurfaceWidget> createState() =>
      _WebCameraSurfaceWidgetState();
}

class _WebCameraSurfaceWidgetState extends State<_WebCameraSurfaceWidget> {
  static int _viewSeq = 0;
  late final String _viewType;
  late final web.HTMLDivElement _container;

  @override
  void initState() {
    super.initState();
    _viewSeq++;
    _viewType = 'pavilion-web-camera-$_viewSeq';
    _container = web.HTMLDivElement()
      ..style.width = '100%'
      ..style.height = '100%'
      ..style.backgroundColor = '#090d14';

    ui_web.platformViewRegistry.registerViewFactory(
      _viewType,
      (int viewId) => _container,
    );

    WidgetsBinding.instance.addPostFrameCallback((_) => _startWebCamera());
  }

  @override
  void didUpdateWidget(covariant _WebCameraSurfaceWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.useFrontCamera != widget.useFrontCamera) {
      _startWebCamera();
    } else {
      _webCamApi?.updateOptions(
        _WebCamUpdateOptions(
          mirrorX: widget.viewModel.mirrorCameraX,
          vitalProfile: widget.viewModel.cameraVitalProfile.name,
        ),
      );
    }
  }

  void _startWebCamera() {
    final api = _webCamApi;
    if (api == null) {
      widget.onStatusText('Web camera bridge script unavailable.');
      return;
    }

    api.start(
      _container,
      _WebCamOptions(
        facingMode: widget.useFrontCamera ? 'user' : 'environment',
        mirrorX: widget.viewModel.mirrorCameraX,
        vitalProfile: widget.viewModel.cameraVitalProfile.name,
        onDetections: ((JSString rawJson) {
          if (!mounted) return;
          try {
            final decoded = jsonDecode(rawJson.toDart) as List<dynamic>;
            final subjects = <BoothSubject>[];
            final boxes = <DetectedBox>[];

            for (final item in decoded) {
              final map = item as Map<String, dynamic>;
              final id = map['id'].toString();
              final label = map['label'].toString();
              final hr = (map['heartRate'] as num).toDouble();
              final rr = (map['respirationRate'] as num).toDouble();
              subjects.add(
                BoothSubject(
                  id: id,
                  label: label,
                  x: (map['x'] as num).toDouble(),
                  y: (map['y'] as num).toDouble(),
                  heartRate: hr,
                  respirationRate: rr,
                  confidence: (map['confidence'] as num?)?.toDouble() ?? 0.9,
                ),
              );
              boxes.add(
                DetectedBox(
                  subjectId: id,
                  label: label,
                  left: (map['left'] as num).toDouble(),
                  top: (map['top'] as num).toDouble(),
                  right: (map['right'] as num).toDouble(),
                  bottom: (map['bottom'] as num).toDouble(),
                  heartRate: hr.round(),
                  respirationRate: rr.round(),
                ),
              );
            }

            widget.viewModel.updateCameraDetections(subjects, boxes);
          } catch (_) {}
        }).toJS,
        onStatus: ((JSString status, JSString message) {
          if (!mounted) return;
          widget.onStatusText(message.toDart);
        }).toJS,
      ),
    );
  }

  @override
  void dispose() {
    _webCamApi?.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return HtmlElementView(viewType: _viewType);
  }
}
