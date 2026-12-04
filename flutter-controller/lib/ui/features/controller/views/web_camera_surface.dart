import 'package:flutter/widgets.dart';

import 'package:booth_vitals_controller/ui/features/controller/view_models/booth_controller_view_model.dart';

import 'web_camera_surface_stub.dart'
    if (dart.library.js_interop) 'web_camera_surface_web.dart' as impl;

Widget buildWebCameraSurface({
  required BoothControllerViewModel viewModel,
  required bool useFrontCamera,
  required ValueChanged<String> onStatusText,
}) {
  return impl.buildWebCameraSurfaceImpl(
    viewModel: viewModel,
    useFrontCamera: useFrontCamera,
    onStatusText: onStatusText,
  );
}
